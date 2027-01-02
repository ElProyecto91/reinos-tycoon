-- Rally Canarias · permisos, RLS y operaciones sensibles.
-- Regla general: el cliente lee lo de su grupo; todo lo que afecta a la competición
-- se escribe solo mediante funciones "security definer".

create schema if not exists app;

create function app.is_member(g uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.group_members m where m.group_id = g and m.user_id = auth.uid()) $$;

create function app.is_admin(g uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.group_members m where m.group_id = g and m.user_id = auth.uid() and m.role = 'admin') $$;

create function app.shares_group(other uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (
  select 1 from public.group_members a join public.group_members b on a.group_id = b.group_id
  where a.user_id = auth.uid() and b.user_id = other) $$;

create function app.champ_group(c uuid) returns uuid
language sql stable security definer set search_path = '' as
$$ select group_id from public.championships where id = c $$;

-- Perfil automático al registrarse.
create function app.on_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(nullif(left(btrim(new.raw_user_meta_data ->> 'display_name'), 20), ''), 'Piloto'));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function app.on_new_user();

----------------------------------------------------------------------- Grupos e invitaciones
create function public.create_group(p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  if not exists (select 1 from public.app_admins where user_id = auth.uid()) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  insert into public.private_groups (name, created_by) values (p_name, auth.uid()) returning id into g;
  insert into public.group_members (group_id, user_id, role) values (g, auth.uid(), 'admin');
  return g;
end $$;

create function public.create_invitation(p_group uuid, p_max_uses int default 1, p_hours int default 72) returns text
language plpgsql security definer set search_path = '' as $$
declare code text;
begin
  if not app.is_admin(p_group) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if p_hours not between 1 and 720 then raise exception 'caducidad_no_valida'; end if;
  -- 244 bits aleatorios.
  code := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.invitations (group_id, code_hash, created_by, max_uses, expires_at)
  values (p_group, encode(sha256(convert_to(code, 'UTF8')), 'hex'), auth.uid(), p_max_uses, now() + make_interval(hours => p_hours));
  return code;
end $$;

create function public.redeem_invitation(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.invitations; g public.private_groups;
begin
  if auth.uid() is null then raise exception 'sin_sesion' using errcode = '42501'; end if;
  select * into inv from public.invitations
   where code_hash = encode(sha256(convert_to(btrim(p_code), 'UTF8')), 'hex') for update;
  if not found or inv.revoked_at is not null or inv.expires_at < now() then
    raise exception 'invitacion_no_valida';
  end if;
  if exists (select 1 from public.group_members where group_id = inv.group_id and user_id = auth.uid()) then
    return inv.group_id;
  end if;
  if inv.uses >= inv.max_uses then raise exception 'invitacion_no_valida'; end if;
  -- El bloqueo del grupo impide superar el aforo con altas simultáneas.
  select * into g from public.private_groups where id = inv.group_id for update;
  if (select count(*) from public.group_members where group_id = g.id) >= g.max_members then
    raise exception 'grupo_completo';
  end if;
  insert into public.group_members (group_id, user_id) values (g.id, auth.uid());
  update public.invitations set uses = uses + 1 where id = inv.id;
  return g.id;
end $$;

create function public.revoke_invitation(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.invitations set revoked_at = now() where id = p_id and app.is_admin(group_id);
  if not found then raise exception 'sin_permiso' using errcode = '42501'; end if;
end $$;

create function public.set_member_role(p_group uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.private_groups where id = p_group for update;
  if not app.is_admin(p_group) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  update public.group_members set role = p_role where group_id = p_group and user_id = p_user;
  if not exists (select 1 from public.group_members where group_id = p_group and role = 'admin') then
    raise exception 'debe_quedar_un_admin';
  end if;
end $$;

create function public.expel_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.private_groups where id = p_group for update;
  if not app.is_admin(p_group) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  delete from public.group_members where group_id = p_group and user_id = p_user;
  if not exists (select 1 from public.group_members where group_id = p_group and role = 'admin') then
    raise exception 'debe_quedar_un_admin';
  end if;
end $$;

----------------------------------------------------------------------- Intentos
create function app.check_times(p_stage text, p_car text, p_drive int, p_penalty int, p_splits int[]) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare st public.stages; c public.cars; bad text[] := '{}';
begin
  select * into st from public.stages where id = p_stage;
  select * into c from public.cars where id = p_car;
  if p_drive is null or p_penalty is null or p_drive <= 0 or p_penalty < 0 or p_penalty > 3600000 then
    raise exception 'tiempos_no_validos';
  end if;
  if coalesce(array_length(p_splits, 1), 0) <> st.splits then bad := bad || 'recorrido_incompleto'::text;
  else
    if exists (select 1 from generate_subscripts(p_splits, 1) i
               where p_splits[i] is null or p_splits[i] <= coalesce(p_splits[i - 1], 0)) then
      bad := bad || 'parciales_desordenados'::text;
    end if;
    if abs(p_splits[st.splits] - p_drive) > 20 then bad := bad || 'tiempo_incoherente'::text; end if;
  end if;
  if p_drive < st.length_m / c.max_speed * 1000 then bad := bad || 'tiempo_imposible'::text; end if;
  return bad;
end $$;

create function public.start_attempt(p_cs uuid, p_tyre text default 'asfalto') returns uuid
language plpgsql security definer set search_path = '' as $$
declare cs public.championship_stages; ch public.championships; e public.championship_entries; used int; new_id uuid;
begin
  select * into cs from public.championship_stages where id = p_cs;
  if not found then raise exception 'prueba_no_disponible'; end if;
  select * into ch from public.championships where id = cs.championship_id;
  if not app.is_member(ch.group_id) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if ch.status <> 'publicado' or now() < cs.opens_at or now() > cs.closes_at then
    raise exception 'fuera_de_plazo';
  end if;
  -- Bloquear la inscripción impide gastar más intentos con peticiones simultáneas.
  select * into e from public.championship_entries where championship_id = ch.id and user_id = auth.uid() for update;
  if not found then raise exception 'sin_inscripcion'; end if;
  select count(*) into used from public.stage_attempts
   where championship_stage_id = p_cs and user_id = auth.uid() and status <> 'anulado';
  if used >= cs.max_attempts then raise exception 'sin_intentos'; end if;
  insert into public.stage_attempts (group_id, championship_stage_id, user_id, stage_id, car_id, condition, tyre, attempt_number)
  values (ch.group_id, p_cs, auth.uid(), cs.stage_id, e.car_id, cs.condition, p_tyre, used + 1)
  returning id into new_id;
  return new_id;
end $$;

create function public.submit_attempt(p_id uuid, p_drive_ms int, p_penalty_ms int, p_splits_ms int[], p_flags text[] default '{}')
returns text
language plpgsql security definer set search_path = '' as $$
declare a public.stage_attempts; closes timestamptz; champ_status text; bad text[]; new_status text; v_flags text[];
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
  if extract(epoch from (clock_timestamp() - a.started_at)) * 1000 + 1000 < p_drive_ms then
    bad := bad || 'reloj_acelerado'::text;
  end if;
  new_status := case when cardinality(bad) > 0 then 'no_valido' when cardinality(v_flags) > 0 then 'revision' else 'valido' end;
  update public.stage_attempts
     set drive_ms = p_drive_ms, penalty_ms = p_penalty_ms, splits_ms = p_splits_ms,
         flags = bad || v_flags, status = new_status, submitted_at = now()
   where id = p_id;
  return new_status;
end $$;

-- Entrenamiento libre (o carreras hechas sin conexión): cuenta para récords, nunca para campeonatos.
create function public.submit_free_attempt(
  p_id uuid, p_group uuid, p_stage text, p_car text, p_condition text, p_tyre text,
  p_drive_ms int, p_penalty_ms int, p_splits_ms int[], p_flags text[] default '{}')
returns text
language plpgsql security definer set search_path = '' as $$
declare bad text[]; st text; existing public.stage_attempts; v_flags text[];
begin
  if not app.is_member(p_group) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  select * into existing from public.stage_attempts where id = p_id;
  if found then
    if existing.user_id <> auth.uid() then raise exception 'sin_permiso' using errcode = '42501'; end if;
    return existing.status; -- duplicado
  end if;
  v_flags := coalesce((select array_agg(left(f, 40)) from unnest(p_flags[1:10]) f), '{}');
  bad := app.check_times(p_stage, p_car, p_drive_ms, p_penalty_ms, p_splits_ms);
  st := case when cardinality(bad) > 0 then 'no_valido' when cardinality(v_flags) > 0 then 'revision' else 'valido' end;
  insert into public.stage_attempts
    (id, group_id, user_id, stage_id, car_id, condition, tyre, drive_ms, penalty_ms, splits_ms, flags, status, submitted_at)
  values (p_id, p_group, auth.uid(), p_stage, p_car, p_condition, p_tyre, p_drive_ms, p_penalty_ms, p_splits_ms, bad || v_flags, st, now());
  return st;
end $$;

-- Resolución de incidencias por el administrador.
create function public.review_attempt(p_id uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.stage_attempts;
begin
  select * into a from public.stage_attempts where id = p_id for update;
  if not found or not app.is_admin(a.group_id) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if p_status not in ('valido', 'no_valido', 'anulado') then raise exception 'estado_no_valido'; end if;
  if p_status = 'valido' and a.drive_ms is null then raise exception 'estado_no_valido'; end if;
  if exists (select 1 from public.championship_stages cs join public.championships c on c.id = cs.championship_id
             where cs.id = a.championship_stage_id and c.status = 'finalizado') then
    raise exception 'campeonato_finalizado';
  end if;
  update public.stage_attempts set status = p_status, review_note = p_note where id = p_id;
end $$;

----------------------------------------------------------------------- Clasificaciones
create function public.stage_ranking(p_cs uuid)
returns table (pos int, user_id uuid, display_name text, car_id text, total_ms int, penalty_ms int, points int, en_revision boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare ch public.championships;
begin
  select c.* into ch from public.championships c join public.championship_stages cs on cs.championship_id = c.id where cs.id = p_cs;
  if not found or not app.is_member(ch.group_id) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return query
    with best as (
      select distinct on (a.user_id) a.user_id, a.car_id, a.total_ms, a.penalty_ms, a.submitted_at, a.status
        from public.stage_attempts a
       where a.championship_stage_id = p_cs and a.status in ('valido', 'revision')
       order by a.user_id, a.total_ms, a.submitted_at
    ), ordered as (
      -- A igualdad de tiempo gana quien lo envió antes.
      select b.*, (row_number() over (order by b.total_ms, b.submitted_at, b.user_id))::int as p from best b
    )
    select o.p, o.user_id, pr.display_name, o.car_id, o.total_ms, o.penalty_ms,
           coalesce(ch.points[o.p], 0), o.status = 'revision'
      from ordered o join public.profiles pr on pr.id = o.user_id
     order by o.p;
end $$;

create function public.championship_standings(p_champ uuid)
returns table (pos int, user_id uuid, display_name text, points int, wins int, podiums int, stages_completed int, total_ms bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare g uuid := app.champ_group(p_champ);
begin
  if g is null or not app.is_member(g) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return query
    with rows as (
      select r.* from public.championship_stages cs, lateral public.stage_ranking(cs.id) r where cs.championship_id = p_champ
    ), agg as (
      select r.user_id, max(r.display_name) as display_name, sum(r.points)::int as points,
             count(*) filter (where r.pos = 1)::int as wins, count(*) filter (where r.pos <= 3)::int as podiums,
             count(*)::int as stages_completed, sum(r.total_ms)::bigint as total_ms
        from rows r group by r.user_id
    )
    select (row_number() over (order by a.points desc, a.wins desc, a.stages_completed desc, a.total_ms, a.user_id))::int,
           a.user_id, a.display_name, a.points, a.wins, a.podiums, a.stages_completed, a.total_ms
      from agg a order by 1;
end $$;

create function public.stage_records(p_group uuid, p_stage text, p_condition text default 'seco')
returns table (user_id uuid, display_name text, car_id text, total_ms int, set_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not app.is_member(p_group) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return query
    select b.user_id, pr.display_name, b.car_id, b.total_ms, b.submitted_at
      from (
        select distinct on (a.user_id) a.user_id, a.car_id, a.total_ms, a.submitted_at
          from public.stage_attempts a
         where a.group_id = p_group and a.stage_id = p_stage and a.condition = p_condition and a.status in ('valido', 'revision')
         order by a.user_id, a.total_ms, a.submitted_at
      ) b join public.profiles pr on pr.id = b.user_id
     order by b.total_ms, b.submitted_at;
end $$;

create function public.publish_championship(p_champ uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.is_admin(app.champ_group(p_champ)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if not exists (select 1 from public.championship_stages where championship_id = p_champ) then raise exception 'sin_tramos'; end if;
  update public.championships set status = 'publicado' where id = p_champ and status = 'borrador';
end $$;

create function public.finalize_championship(p_champ uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.is_admin(app.champ_group(p_champ)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  perform 1 from public.championships where id = p_champ and status = 'publicado' for update;
  if not found then raise exception 'estado_no_valido'; end if;
  insert into public.championship_results (championship_id, user_id, position, points, wins, podiums, stages_completed, total_ms)
  select p_champ, s.user_id, s.pos, s.points, s.wins, s.podiums, s.stages_completed, s.total_ms
    from public.championship_standings(p_champ) s;
  insert into public.achievements (user_id, code, championship_id)
  select r.user_id, 'campeon', p_champ from public.championship_results r
   where r.championship_id = p_champ and r.position = 1
  on conflict do nothing;
  update public.championships set status = 'finalizado', finished_at = now() where id = p_champ;
end $$;

----------------------------------------------------------------------- RLS
do $$
declare t text;
begin
  foreach t in array array['profiles','app_admins','private_groups','group_members','invitations','cars','player_cars','stages',
                           'championships','championship_stages','championship_entries','stage_attempts','race_ghosts',
                           'championship_results','achievements'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

grant select on public.profiles, public.private_groups, public.group_members, public.cars, public.player_cars, public.stages,
  public.championships, public.championship_stages, public.championship_entries, public.stage_attempts, public.race_ghosts,
  public.championship_results, public.achievements to authenticated;
grant select (id, group_id, created_by, max_uses, uses, expires_at, revoked_at, created_at) on public.invitations to authenticated;
grant update (display_name, updated_at) on public.profiles to authenticated;
grant insert, update, delete on public.player_cars to authenticated;
grant insert (group_id, name, points), update (name, points), delete on public.championships to authenticated;
grant insert, update, delete on public.championship_stages to authenticated;
grant insert (championship_id, car_id), update (car_id) on public.championship_entries to authenticated;
grant insert (attempt_id, data) on public.race_ghosts to authenticated;

create policy perfil_leer on public.profiles for select to authenticated using (id = auth.uid() or app.shares_group(id));
create policy perfil_editar on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy grupo_leer on public.private_groups for select to authenticated using (app.is_member(id));
create policy miembros_leer on public.group_members for select to authenticated using (app.is_member(group_id));
create policy invitaciones_leer on public.invitations for select to authenticated using (app.is_admin(group_id));

create policy coches_leer on public.cars for select to authenticated using (true);
create policy tramos_leer on public.stages for select to authenticated using (true);

create policy garaje_leer on public.player_cars for select to authenticated using (user_id = auth.uid() or app.shares_group(user_id));
create policy garaje_propio on public.player_cars for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy camp_leer on public.championships for select to authenticated
  using (app.is_admin(group_id) or (app.is_member(group_id) and status <> 'borrador'));
create policy camp_crear on public.championships for insert to authenticated
  with check (app.is_admin(group_id) and status = 'borrador' and created_by = auth.uid());
create policy camp_editar on public.championships for update to authenticated
  using (app.is_admin(group_id) and status <> 'finalizado') with check (app.is_admin(group_id));
create policy camp_borrar on public.championships for delete to authenticated using (app.is_admin(group_id) and status = 'borrador');

create policy cs_leer on public.championship_stages for select to authenticated
  using (exists (select 1 from public.championships c where c.id = championship_id));
create policy cs_admin on public.championship_stages for all to authenticated
  using (app.is_admin(app.champ_group(championship_id))
         and exists (select 1 from public.championships c where c.id = championship_id and c.status <> 'finalizado'))
  with check (app.is_admin(app.champ_group(championship_id))
         and exists (select 1 from public.championships c where c.id = championship_id and c.status <> 'finalizado'));

create policy insc_leer on public.championship_entries for select to authenticated
  using (app.is_member(app.champ_group(championship_id)));
create policy insc_crear on public.championship_entries for insert to authenticated
  with check (user_id = auth.uid() and app.is_member(app.champ_group(championship_id))
              and exists (select 1 from public.championships c where c.id = championship_id and c.status = 'publicado'));
create policy insc_editar on public.championship_entries for update to authenticated
  using (user_id = auth.uid() and app.is_member(app.champ_group(championship_id))) with check (user_id = auth.uid());

create policy intentos_leer on public.stage_attempts for select to authenticated using (app.is_member(group_id));

create policy fantasma_leer on public.race_ghosts for select to authenticated
  using (exists (select 1 from public.stage_attempts a where a.id = attempt_id));
create policy fantasma_crear on public.race_ghosts for insert to authenticated
  with check (exists (select 1 from public.stage_attempts a where a.id = attempt_id and a.user_id = auth.uid()));

create policy resultados_leer on public.championship_results for select to authenticated
  using (app.is_member(app.champ_group(championship_id)));
create policy logros_leer on public.achievements for select to authenticated using (user_id = auth.uid() or app.shares_group(user_id));

----------------------------------------------------------------------- Ejecución de funciones
grant usage on schema app to authenticated;
revoke execute on all functions in schema public from public, anon;
revoke execute on all functions in schema app from public, anon;
grant execute on function app.is_member(uuid), app.is_admin(uuid), app.shares_group(uuid), app.champ_group(uuid) to authenticated;
grant execute on function
  public.create_group(text), public.create_invitation(uuid, int, int), public.redeem_invitation(text), public.revoke_invitation(uuid),
  public.set_member_role(uuid, uuid, text), public.expel_member(uuid, uuid), public.start_attempt(uuid, text),
  public.submit_attempt(uuid, int, int, int[], text[]),
  public.submit_free_attempt(uuid, uuid, text, text, text, text, int, int, int[], text[]),
  public.review_attempt(uuid, text, text), public.stage_ranking(uuid), public.championship_standings(uuid),
  public.stage_records(uuid, text, text), public.publish_championship(uuid), public.finalize_championship(uuid)
  to authenticated;
