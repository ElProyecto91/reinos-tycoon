-- Rally Canarias · hora, daños y asistencia, fantasmas, comentarios, duelos y estadísticas.

----------------------------------------------------------------------- Columnas nuevas
alter table public.championship_stages add column hour text not null default 'dia' check (hour in ('dia', 'tarde', 'noche'));
alter table public.championships add column damage text not null default 'no' check (damage in ('no', 'leves', 'reales'));
grant insert (damage) on public.championships to authenticated;

-- Estado del coche en el campeonato, en porcentajes, y minutos de asistencia que quedan.
alter table public.championship_entries
  add column wear jsonb not null default '{"motor":0,"direccion":0,"suspension":0,"cambio":0}',
  add column service_min int not null default 20 check (service_min between 0 and 20);

alter table public.stage_attempts
  add column hour text not null default 'dia' check (hour in ('dia', 'tarde', 'noche')),
  add column damage text not null default 'no' check (damage in ('no', 'leves', 'reales')),
  add column wear_start jsonb,
  add column wear_end jsonb;

alter table public.race_ghosts add column look jsonb not null default '{}' check (octet_length(look::text) < 600);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.private_groups (id) on delete cascade,
  -- Sin campeonato es la charla general de la sala.
  championship_id uuid references public.championships (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 300),
  created_at timestamptz not null default now()
);
create index comments_place_idx on public.comments (group_id, championship_id, created_at desc);
create index comments_user_idx on public.comments (user_id, created_at desc);
alter table public.comments enable row level security;
revoke all on public.comments from anon, authenticated;
grant select on public.comments to authenticated;
create policy comentarios_leer on public.comments for select to authenticated
  using (app.is_member(group_id) and (championship_id is null or exists (select 1 from public.championships c where c.id = championship_id)));

----------------------------------------------------------------------- Coche fijo tras el primer intento
create function app.lock_car() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.car_id <> old.car_id and exists (
    select 1 from public.stage_attempts a join public.championship_stages cs on cs.id = a.championship_stage_id
     where cs.championship_id = old.championship_id and a.user_id = old.user_id) then
    raise exception 'coche_bloqueado';
  end if;
  return new;
end $$;
create trigger lock_car before update of car_id on public.championship_entries for each row execute function app.lock_car();

----------------------------------------------------------------------- Daños
-- Solo las cuatro partes, en enteros de 0 a 100. Nulo si llega cualquier otra cosa.
create function app.clean_wear(w jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare part text; v numeric; res jsonb := '{}';
begin
  if w is null or jsonb_typeof(w) <> 'object' then return null; end if;
  foreach part in array array['motor', 'direccion', 'suspension', 'cambio'] loop
    if jsonb_typeof(w -> part) is distinct from 'number' then return null; end if;
    v := (w ->> part)::numeric;
    res := res || jsonb_build_object(part, least(100, greatest(0, round(v)))::int);
  end loop;
  return res;
end $$;

create or replace function public.start_attempt(p_cs uuid, p_tyre text default 'asfalto') returns uuid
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
  insert into public.stage_attempts (group_id, championship_stage_id, user_id, stage_id, car_id, condition, tyre, attempt_number, hour, damage, wear_start)
  values (ch.group_id, p_cs, auth.uid(), cs.stage_id, e.car_id, cs.condition, p_tyre, used + 1, cs.hour, ch.damage,
          case when ch.damage <> 'no' then e.wear end)
  returning id into new_id;
  return new_id;
end $$;

-- Con un argumento más hay que sustituirla: dos versiones a la vez serían ambiguas para quien no lo manda.
drop function public.submit_attempt(uuid, int, int, int[], text[]);
create function public.submit_attempt(p_id uuid, p_drive_ms int, p_penalty_ms int, p_splits_ms int[], p_flags text[] default '{}', p_wear jsonb default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare a public.stage_attempts; cs public.championship_stages; champ_status text; bad text[]; new_status text; v_flags text[]; v_wear jsonb; part text; elapsed numeric;
begin
  select * into a from public.stage_attempts where id = p_id and user_id = auth.uid() for update;
  if not found or not app.is_member(a.group_id) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if a.status <> 'en_curso' then
    -- Reenvío tras un corte de red: se acepta sin cambiar nada.
    if a.drive_ms = p_drive_ms and a.penalty_ms = p_penalty_ms then return a.status; end if;
    raise exception 'intento_ya_enviado';
  end if;
  select * into cs from public.championship_stages where id = a.championship_stage_id;
  select status into champ_status from public.championships where id = cs.championship_id;
  -- 24 h de margen para quien corrió sin conexión.
  if champ_status = 'finalizado' or now() > cs.closes_at + interval '24 hours' then raise exception 'fuera_de_plazo'; end if;

  v_flags := coalesce((select array_agg(left(f, 40)) from unnest(p_flags[1:10]) f), '{}');
  bad := app.check_times(a.stage_id, a.car_id, p_drive_ms, p_penalty_ms, p_splits_ms);
  -- El reloj del servidor no se puede acelerar desde el cliente.
  elapsed := extract(epoch from (clock_timestamp() - a.started_at)) * 1000;
  if elapsed + 1000 < p_drive_ms then bad := bad || 'reloj_acelerado'::text; end if;
  if elapsed > p_drive_ms + 15 * 60000 then v_flags := v_flags || 'envio_tardio'::text; end if;
  if a.damage <> 'no' then
    v_wear := app.clean_wear(p_wear);
    if v_wear is null then
      v_wear := a.wear_start;
      v_flags := v_flags || 'danos_incoherentes'::text;
    end if;
    foreach part in array array['motor', 'direccion', 'suspension', 'cambio'] loop
      -- En el tramo no hay taller: nada puede llegar mejor de lo que salió.
      if (v_wear ->> part)::int < (a.wear_start ->> part)::int then
        if not 'danos_incoherentes' = any (v_flags) then v_flags := v_flags || 'danos_incoherentes'::text; end if;
        v_wear := v_wear || jsonb_build_object(part, (a.wear_start ->> part)::int);
      end if;
    end loop;
    update public.championship_entries e
       set service_min = 20,
           wear = (select jsonb_object_agg(k, greatest((e.wear ->> k)::int, (v_wear ->> k)::int))
                     from unnest(array['motor', 'direccion', 'suspension', 'cambio']) k)
     where e.championship_id = cs.championship_id and e.user_id = a.user_id;
  end if;
  new_status := case when cardinality(bad) > 0 then 'no_valido' when cardinality(v_flags) > 0 then 'revision' else 'valido' end;
  update public.stage_attempts
     set drive_ms = p_drive_ms, penalty_ms = p_penalty_ms, splits_ms = p_splits_ms, wear_end = v_wear,
         flags = bad || v_flags, status = new_status, submitted_at = now()
   where id = p_id;
  return new_status;
end $$;

-- Parque de asistencia: 20 minutos después de cada tramo. Si no alcanza, repara lo que dé tiempo.
create function public.repair_car(p_champ uuid, p_part text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare e public.championship_entries; per_point numeric; worn int; fixed int;
begin
  per_point := case p_part when 'motor' then 0.25 when 'direccion' then 0.12 when 'suspension' then 0.15 when 'cambio' then 0.2 end;
  if per_point is null then raise exception 'estado_no_valido'; end if;
  select * into e from public.championship_entries where championship_id = p_champ and user_id = auth.uid() for update;
  if not found or not coalesce(app.is_member(app.champ_group(p_champ)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if not exists (select 1 from public.championships where id = p_champ and status = 'publicado') then raise exception 'estado_no_valido'; end if;
  worn := (e.wear ->> p_part)::int;
  if worn = 0 then return e.wear; end if;
  fixed := least(worn, floor(e.service_min / per_point))::int;
  if fixed <= 0 then raise exception 'sin_tiempo_asistencia'; end if;
  update public.championship_entries
     set wear = wear || jsonb_build_object(p_part, worn - fixed),
         service_min = greatest(0, service_min - ceil(fixed * per_point))::int
   where championship_id = p_champ and user_id = auth.uid()
  returning wear into e.wear;
  return e.wear;
end $$;

----------------------------------------------------------------------- Fantasmas
-- Uno por piloto y prueba (el del mejor tiempo): así el espacio gratuito no se llena.
drop policy fantasma_crear on public.race_ghosts;
revoke insert on public.race_ghosts from authenticated;

create function public.save_ghost(p_attempt uuid, p_data text, p_look jsonb default '{}') returns boolean
language plpgsql security definer set search_path = '' as $$
declare a public.stage_attempts;
begin
  select * into a from public.stage_attempts where id = p_attempt and user_id = auth.uid();
  if not found or not app.is_member(a.group_id) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if a.status not in ('valido', 'revision') then raise exception 'estado_no_valido'; end if;
  if p_data is null or p_data !~ '^[0-9A-Za-z,:+/=-]+$' or octet_length(p_data) > 400000
     or p_look is null or jsonb_typeof(p_look) <> 'object' then raise exception 'repeticion_no_valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(a.user_id::text || coalesce(a.championship_stage_id::text, a.group_id::text || a.stage_id || a.condition), 0));
  if exists (
    select 1 from public.race_ghosts g join public.stage_attempts b on b.id = g.attempt_id
     where b.user_id = a.user_id and b.group_id = a.group_id and b.stage_id = a.stage_id and b.condition = a.condition
       and b.championship_stage_id is not distinct from a.championship_stage_id
       and b.status in ('valido', 'revision') and b.id <> a.id and b.total_ms <= a.total_ms) then
    return false;
  end if;
  delete from public.race_ghosts g using public.stage_attempts b
   where b.id = g.attempt_id and b.user_id = a.user_id and b.group_id = a.group_id and b.stage_id = a.stage_id and b.condition = a.condition
     and b.championship_stage_id is not distinct from a.championship_stage_id;
  insert into public.race_ghosts (attempt_id, data, look) values (a.id, p_data, p_look);
  return true;
end $$;

-- Mejor intento de cada piloto en un tramo, con parciales y si hay repetición.
create function public.stage_best(p_group uuid, p_stage text, p_condition text default 'seco')
returns table (attempt_id uuid, user_id uuid, display_name text, car_id text, total_ms int, splits_ms int[], set_at timestamptz, has_ghost boolean)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not app.is_member(p_group) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return query
    select b.id, b.user_id, pr.display_name, b.car_id, b.total_ms, b.splits_ms, b.submitted_at,
           exists (select 1 from public.race_ghosts g where g.attempt_id = b.id)
      from (
        select distinct on (a.user_id) a.* from public.stage_attempts a
         where a.group_id = p_group and a.stage_id = p_stage and a.condition = p_condition and a.status in ('valido', 'revision')
         order by a.user_id, a.total_ms, a.submitted_at
      ) b join public.profiles pr on pr.id = b.user_id
     order by b.total_ms, b.submitted_at;
end $$;

----------------------------------------------------------------------- Duelo y estadísticas
create function public.duel(p_group uuid, p_a uuid, p_b uuid)
returns table (stage_id text, condition text, a_ms int, b_ms int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not app.is_member(p_group) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return query
    select a.stage_id, a.condition, min(a.total_ms) filter (where a.user_id = p_a), min(a.total_ms) filter (where a.user_id = p_b)
      from public.stage_attempts a
     where a.group_id = p_group and a.user_id in (p_a, p_b) and a.status in ('valido', 'revision')
     group by a.stage_id, a.condition
    having count(distinct a.user_id) = 2
     order by a.stage_id, a.condition;
end $$;

create function public.group_stats(p_group uuid)
returns table (user_id uuid, display_name text, attempts int, km numeric, clean int, records int, championships int, titles int, podiums int, stage_wins int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not app.is_member(p_group) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return query
    with done as (
      select a.user_id, count(*)::int as attempts, sum(s.length_m) / 1000 as km, count(*) filter (where a.penalty_ms = 0)::int as clean
        from public.stage_attempts a join public.stages s on s.id = a.stage_id
       where a.group_id = p_group and a.status in ('valido', 'revision') group by a.user_id
    ), best as (
      select distinct on (a.stage_id, a.condition) a.user_id from public.stage_attempts a
       where a.group_id = p_group and a.status in ('valido', 'revision')
       order by a.stage_id, a.condition, a.total_ms, a.submitted_at
    ), champs as (
      select r.user_id, count(*)::int as championships, count(*) filter (where r.position = 1)::int as titles,
             count(*) filter (where r.position <= 3)::int as podiums, sum(r.wins)::int as stage_wins
        from public.championship_results r join public.championships c on c.id = r.championship_id
       where c.group_id = p_group group by r.user_id
    )
    select m.user_id, p.display_name, coalesce(d.attempts, 0), round(coalesce(d.km, 0), 1), coalesce(d.clean, 0),
           (select count(*) from best b where b.user_id = m.user_id)::int,
           coalesce(c.championships, 0), coalesce(c.titles, 0), coalesce(c.podiums, 0), coalesce(c.stage_wins, 0)
      from public.group_members m join public.profiles p on p.id = m.user_id
      left join done d on d.user_id = m.user_id left join champs c on c.user_id = m.user_id
     where m.group_id = p_group
     order by 8 desc, 10 desc, 6 desc, 4 desc, p.display_name;
end $$;

----------------------------------------------------------------------- Comentarios
create function public.post_comment(p_group uuid, p_champ uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid;
begin
  if not app.is_member(p_group) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if p_champ is not null and not exists (
    select 1 from public.championships c where c.id = p_champ and c.group_id = p_group and (c.status <> 'borrador' or app.is_admin(p_group))) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('comentario' || auth.uid()::text, 0));
  if (select count(*) from public.comments where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 8 then
    raise exception 'demasiados_mensajes';
  end if;
  insert into public.comments (group_id, championship_id, user_id, body) values (p_group, p_champ, auth.uid(), btrim(p_body)) returning id into new_id;
  -- Se conservan los 500 últimos de cada conversación.
  delete from public.comments where id in (
    select id from public.comments where group_id = p_group and championship_id is not distinct from p_champ
     order by created_at desc, id offset 500);
  return new_id;
end $$;

create function public.delete_comment(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.comments where id = p_id and app.is_member(group_id) and (user_id = auth.uid() or app.is_admin(group_id));
  if not found then raise exception 'sin_permiso' using errcode = '42501'; end if;
end $$;

revoke execute on all functions in schema public from public, anon;
revoke execute on function app.lock_car(), app.clean_wear(jsonb) from public, anon, authenticated;
grant execute on function
  public.start_attempt(uuid, text), public.submit_attempt(uuid, int, int, int[], text[], jsonb), public.repair_car(uuid, text),
  public.save_ghost(uuid, text, jsonb), public.stage_best(uuid, text, text), public.duel(uuid, uuid, uuid), public.group_stats(uuid),
  public.post_comment(uuid, uuid, text), public.delete_comment(uuid)
  to authenticated;
