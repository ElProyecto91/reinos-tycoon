-- Rally Canarias · altas por invitación, sin correos.
-- El correo gratuito de Supabase solo llega al equipo de la organización, así que las cuentas
-- las crea la función "cuentas" (supabase/functions) a cambio de un código válido.

create function app.hash(p_code text) returns text
language sql immutable set search_path = '' as
$$ select encode(sha256(convert_to(btrim(p_code), 'UTF8')), 'hex') $$;

-- Código de un solo uso para la persona dueña del juego. Se crea a mano (ver README).
create table app.founder_codes (
  code_hash text primary key,
  expires_at timestamptz not null,
  used_at timestamptz
);

create table app.recovery_codes (
  code_hash text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz
);
create index recovery_codes_user_idx on app.recovery_codes (user_id);
create index recovery_codes_creator_idx on app.recovery_codes (created_by);
alter table app.founder_codes enable row level security;
alter table app.recovery_codes enable row level security;

-- Canje de una invitación para un usuario concreto.
create function app.redeem_for(p_code text, p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.invitations; g public.private_groups;
begin
  if p_user is null then raise exception 'sin_sesion' using errcode = '42501'; end if;
  select * into inv from public.invitations where code_hash = app.hash(p_code) for update;
  if not found or inv.revoked_at is not null or inv.expires_at < now() then
    raise exception 'invitacion_no_valida';
  end if;
  if exists (select 1 from public.group_members where group_id = inv.group_id and user_id = p_user) then
    return inv.group_id;
  end if;
  if inv.uses >= inv.max_uses then raise exception 'invitacion_no_valida'; end if;
  -- El bloqueo del grupo impide superar el aforo con altas simultáneas.
  select * into g from public.private_groups where id = inv.group_id for update;
  if (select count(*) from public.group_members where group_id = g.id) >= g.max_members then
    raise exception 'grupo_completo';
  end if;
  insert into public.group_members (group_id, user_id) values (g.id, p_user);
  update public.invitations set uses = uses + 1 where id = inv.id;
  return g.id;
end $$;

create or replace function public.redeem_invitation(p_code text) returns uuid
language sql security definer set search_path = '' as
$$ select app.redeem_for(p_code, auth.uid()) $$;

-- ¿Merece la pena crear la cuenta? Solo para la función "cuentas".
create function public.signup_code_ok(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.founder_codes f
                  where f.code_hash = app.hash(p_code) and f.used_at is null and f.expires_at > now())
      or exists (select 1 from public.invitations i
                  where i.code_hash = app.hash(p_code) and i.revoked_at is null and i.expires_at > now() and i.uses < i.max_uses
                    and (select count(*) from public.group_members m where m.group_id = i.group_id)
                        < (select g.max_members from public.private_groups g where g.id = i.group_id)) $$;

-- Gasta el código en nombre de la cuenta recién creada.
create function public.signup_claim(p_code text, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app.founder_codes set used_at = now()
   where code_hash = app.hash(p_code) and used_at is null and expires_at > now();
  if found then
    insert into public.app_admins (user_id) values (p_user) on conflict do nothing;
  else
    perform app.redeem_for(p_code, p_user);
  end if;
end $$;

create function public.can_create_group() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.app_admins where user_id = auth.uid()) $$;

-- Contraseña olvidada: la persona dueña del juego entrega un enlace de un solo uso.
-- No vale el administrador de una sala: podría quedarse con cuentas que están en otras.
create function public.create_recovery(p_user uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare code text;
begin
  if not public.can_create_group() or not app.shares_group(p_user)
     or exists (select 1 from public.app_admins where user_id = p_user) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  code := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  delete from app.recovery_codes where user_id = p_user;
  insert into app.recovery_codes (code_hash, user_id, created_by, expires_at)
  values (app.hash(code), p_user, auth.uid(), now() + interval '24 hours');
  return code;
end $$;

create function public.recovery_claim(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  update app.recovery_codes set used_at = now()
   where code_hash = app.hash(p_code) and used_at is null and expires_at > now()
  returning user_id into u;
  if u is null then raise exception 'enlace_no_valido'; end if;
  return u;
end $$;

-- Igual que antes, más un aviso si el resultado llega mucho después de lo que duró la carrera:
-- puede ser un corte de red o un intento repetido desde cero. Lo decide el administrador.
create or replace function public.submit_attempt(p_id uuid, p_drive_ms int, p_penalty_ms int, p_splits_ms int[], p_flags text[] default '{}')
returns text
language plpgsql security definer set search_path = '' as $$
declare a public.stage_attempts; closes timestamptz; champ_status text; bad text[]; new_status text; v_flags text[]; elapsed numeric;
begin
  select * into a from public.stage_attempts where id = p_id and user_id = auth.uid() for update;
  if not found or not app.is_member(a.group_id) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if a.status <> 'en_curso' then
    -- Reenvío tras un corte de red: se acepta sin cambiar nada.
    if a.drive_ms = p_drive_ms and a.penalty_ms = p_penalty_ms then return a.status; end if;
    raise exception 'intento_ya_enviado';
  end if;
  select cs.closes_at, c.status into closes, champ_status
    from public.championship_stages cs join public.championships c on c.id = cs.championship_id
   where cs.id = a.championship_stage_id;
  -- 24 h de margen para quien corrió sin conexión.
  if champ_status = 'finalizado' or now() > closes + interval '24 hours' then raise exception 'fuera_de_plazo'; end if;

  v_flags := coalesce((select array_agg(left(f, 40)) from unnest(p_flags[1:10]) f), '{}');
  bad := app.check_times(a.stage_id, a.car_id, p_drive_ms, p_penalty_ms, p_splits_ms);
  -- El reloj del servidor no se puede acelerar desde el cliente.
  elapsed := extract(epoch from (clock_timestamp() - a.started_at)) * 1000;
  if elapsed + 1000 < p_drive_ms then bad := bad || 'reloj_acelerado'::text; end if;
  if elapsed > p_drive_ms + 15 * 60000 then v_flags := v_flags || 'envio_tardio'::text; end if;
  new_status := case when cardinality(bad) > 0 then 'no_valido' when cardinality(v_flags) > 0 then 'revision' else 'valido' end;
  update public.stage_attempts
     set drive_ms = p_drive_ms, penalty_ms = p_penalty_ms, splits_ms = p_splits_ms,
         flags = bad || v_flags, status = new_status, submitted_at = now()
   where id = p_id;
  return new_status;
end $$;

----------------------------------------------------------------------- Permisos
revoke all on app.founder_codes, app.recovery_codes from public, anon, authenticated;
revoke execute on function app.hash(text), app.redeem_for(text, uuid) from public, anon, authenticated;
revoke execute on function public.signup_code_ok(text), public.signup_claim(text, uuid), public.recovery_claim(text),
  public.can_create_group(), public.create_recovery(uuid) from public, anon, authenticated;
grant execute on function public.can_create_group(), public.create_recovery(uuid) to authenticated;
grant execute on function public.signup_code_ok(text), public.signup_claim(text, uuid), public.recovery_claim(text) to service_role;
