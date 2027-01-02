-- Progresión para toda la tabla y votación por mayoría. Solo añade: las ligas ya creadas no llevan estas reglas y siguen igual,
-- y un cliente antiguo que cree una liga sin mencionarlas tampoco las activa.
--   rest   créditos para quien se clasifica por detrás del último puesto con premio propio
--   goals  créditos por cada objetivo personal del día (0: sin objetivos)
--   vote   quién hace falta para adelantar: 'todos' o 'mayoria'
create or replace function app.league_defaults() returns jsonb language sql immutable set search_path = '' as $$
  select '{"prizes":[500,350,250,150,100],"bonus":25,"points":[25,18,15,12,10,8,6,4,2,1],
           "repair":{"leve":5,"moderado":15,"importante":30,"grave":45,"critico":60},
           "costs":[100,250,500],"max_levels":10,"start_levels":2,"level_days":2,"garage":2,"damage":"reales","retire":"no","wet":25,
           "rest":0,"goals":0,"vote":"todos"}'::jsonb $$;

-- Igual que la anterior, más las tres reglas nuevas.
create or replace function app.league_config(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare c jsonb := app.league_defaults(); k text;
begin
  if jsonb_typeof(coalesce(p, '{}')) <> 'object' then raise exception 'reglas_no_validas'; end if;
  for k in select jsonb_object_keys(c) loop
    if p ? k then c := c || jsonb_build_object(k, p -> k); end if;
  end loop;
  foreach k in array array['prizes', 'points', 'costs'] loop
    if jsonb_typeof(c -> k) <> 'array' or jsonb_array_length(c -> k) not between 1 and 50
       or exists (select 1 from jsonb_array_elements(c -> k) e where not app.is_int(e, 0, 100000)) then raise exception 'reglas_no_validas'; end if;
  end loop;
  if jsonb_array_length(c -> 'costs') <> 3 or jsonb_typeof(c -> 'repair') <> 'object' then raise exception 'reglas_no_validas'; end if;
  foreach k in array array['leve', 'moderado', 'importante', 'grave', 'critico'] loop
    if not app.is_int(c -> 'repair' -> k, 1, 1440) then raise exception 'reglas_no_validas'; end if;
  end loop;
  if not (app.is_int(c -> 'bonus', 0, 100000) and app.is_int(c -> 'max_levels', 0, 24) and app.is_int(c -> 'start_levels', 0, 24)
          and app.is_int(c -> 'level_days', 1, 60) and app.is_int(c -> 'garage', 1, 7) and app.is_int(c -> 'wet', 0, 100)
          and app.is_int(c -> 'rest', 0, 100000) and app.is_int(c -> 'goals', 0, 1000) and coalesce(c ->> 'vote' in ('todos', 'mayoria'), false)
          and coalesce(c ->> 'damage' in ('no', 'leves', 'reales'), false) and coalesce(c ->> 'retire' in ('no', 'roto', 'critico'), false)) then raise exception 'reglas_no_validas'; end if;
  return c;
end $$;

alter table public.league_credits drop constraint league_credits_kind_check;
alter table public.league_credits add constraint league_credits_kind_check check (kind in ('puesto', 'participacion', 'mejora', 'estetica', 'objetivo'));

----------------------------------------------------------------------- Objetivos personales
-- Salen de lo que el servidor ya sabe. «applies»: si hoy tiene sentido para esa persona.
--   limpia    una vuelta válida sin penalización
--   entero    la mejor vuelta no daña ninguna pieza más de un 10 %
--   progreso  más cerca del líder, en proporción, que en la última jornada corrida (o ganar)
create function app.day_goals(p_day public.league_days, p_config jsonb, p_user uuid) returns table (id text, applies boolean, done boolean)
language sql stable security definer set search_path = '' as $$
  with mine as (select k.best_ms, k.pos, a.wear_start, a.wear_end from app.day_ranking(p_day.id) k join public.league_attempts a on a.id = k.attempt_id where k.user_id = p_user),
  lead as (select min(best_ms) as ms from app.day_ranking(p_day.id)),
  before as (
    select e.best_ms::numeric / (select min(x.best_ms) from public.league_entries x where x.day_id = d.id) as gap
      from public.league_days d join public.league_entries e on e.day_id = d.id
     where d.league_id = p_day.league_id and d.n < p_day.n and d.status = 'cerrada' and e.user_id = p_user and e.best_ms is not null order by d.n desc limit 1)
  select 'limpia', true, exists (select 1 from public.league_attempts a where a.day_id = p_day.id and a.user_id = p_user and a.status = 'valido' and a.penalty_ms = 0)
  union all
  select 'entero', p_config ->> 'damage' <> 'no', coalesce((select m.wear_end is not null and not exists (
      select 1 from unnest(app.parts()) p where (m.wear_end ->> p)::int - (m.wear_start ->> p)::int > 10) from mine m), false)
  union all
  select 'progreso', exists (select 1 from before), coalesce((select m.pos = 1 or m.best_ms::numeric / l.ms < b.gap from mine m, lead l, before b), false) $$;

----------------------------------------------------------------------- Piezas que se ganan corriendo
-- Con tantas jornadas completas (tres vueltas válidas), una pieza nueva: más o menos una por semana, gane quien gane. No se compran.
create function app.milestones() returns table (at int, item text) language sql immutable set search_path = '' as
$$ values (3, 'focos'), (8, 'pinzas'), (13, 'banderin'), (18, 'capo'), (24, 'parasol') $$;

create function app.full_days(p_league uuid, p_user uuid) returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from (select a.day_id from public.league_attempts a join public.league_days d on d.id = a.day_id
    where d.league_id = p_league and d.status = 'cerrada' and a.user_id = p_user and a.status = 'valido' group by a.day_id having count(*) >= 3) x $$;

-- Lo ganado no se quita, aunque después se rechace un tiempo.
create function app.give_items(p_league uuid) returns void language sql security definer set search_path = '' as $$
  update public.league_players p set extras = p.extras || won.items
    from (select q.user_id, array_agg(m.item order by m.at) as items from public.league_players q cross join app.milestones() m
           where q.league_id = p_league and not m.item = any (q.extras) and app.full_days(p_league, q.user_id) >= m.at group by q.user_id) won
   where p.league_id = p_league and p.user_id = won.user_id $$;

----------------------------------------------------------------------- Reparto
create or replace function app.award_day(p_day public.league_days, p_config jsonb, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; g record; prize int; extra int; won int; due int; each_goal int := coalesce((p_config ->> 'goals')::int, 0);
begin
  for r in select e.user_id, k.pos, k.tied, k.best_ms, coalesce(k.finished, 0) as finished
             from public.league_entries e left join app.day_ranking(p_day.id) k on k.user_id = e.user_id
            where e.day_id = p_day.id order by e.user_id loop
    -- Empate total: se suman los premios de los puestos ocupados y se reparten a partes iguales, sin decimales.
    prize := 0;
    if r.pos is not null then
      select coalesce(sum(coalesce((p_config -> 'prizes' ->> (k - 1))::int, (p_config ->> 'rest')::int, 0)), 0) / r.tied into prize from generate_series(r.pos, r.pos + r.tied - 1) k;
    end if;
    extra := case when r.finished >= 3 then (p_config ->> 'bonus')::int else 0 end;
    perform app.pay(p_day, r.user_id, 'puesto', 'puesto', prize, jsonb_build_object('day', p_day.n) || case when r.pos is null then '{}' else jsonb_build_object('pos', r.pos, 'tied', r.tied) end, p_at);
    perform app.pay(p_day, r.user_id, 'participacion', 'tres', extra, jsonb_build_object('day', p_day.n), p_at);
    won := 0;
    if each_goal > 0 then
      for g in select * from app.day_goals(p_day, p_config, r.user_id) loop
        due := case when g.applies and g.done then each_goal else 0 end;
        won := won + due;
        perform app.pay(p_day, r.user_id, 'objetivo', 'objetivo:' || g.id, due, jsonb_build_object('day', p_day.n, 'goal', g.id), p_at);
      end loop;
    end if;
    update public.league_entries set pos = r.pos, best_ms = r.best_ms,
           points = case when r.pos is null then 0 else coalesce((p_config -> 'points' ->> (r.pos - 1))::int, 0) end,
           credits = case when r.pos is null then null else prize + extra + won end
     where day_id = p_day.id and user_id = r.user_id;
  end loop;
end $$;

create or replace function app.close_day(p_day public.league_days, p_config jsonb, p_how text, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  update public.league_attempts set status = 'no_terminado' where day_id = p_day.id and status = 'en_curso';
  for r in select user_id from public.league_entries where day_id = p_day.id and not settled order by user_id loop
    perform app.settle(p_day, r.user_id, p_at);
  end loop;
  perform app.award_day(p_day, p_config, p_at);
  update public.league_days set status = 'cerrada', closed_at = p_at, closed_by = p_how where id = p_day.id;
  perform app.give_items(p_day.league_id);
end $$;

-- Corregir un tiempo cambia también la referencia con la que se midió el progreso de las jornadas siguientes: se repasan en orden.
create function app.award_from(p_day public.league_days, p_config jsonb, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.league_days;
begin
  for d in select * from public.league_days where league_id = p_day.league_id and status = 'cerrada'
            and (n = p_day.n or (n > p_day.n and coalesce((p_config ->> 'goals')::int, 0) > 0)) order by n loop
    perform app.award_day(d, p_config, p_at);
  end loop;
  perform app.give_items(p_day.league_id);
end $$;

-- Como en la versión anterior; con la jornada cerrada rehace el reparto con `award_from`.
create or replace function public.review_league_attempt(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.league_attempts; d public.league_days; e public.league_entries; l public.leagues;
begin
  select * into a from public.league_attempts where id = p_id;
  if not found or not coalesce(app.is_admin(app.league_group(app.day_league(a.day_id))), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  l := app.league_tick(app.day_league(a.day_id));
  select * into a from public.league_attempts where id = p_id;
  select * into d from public.league_days where id = a.day_id;
  if l.status = 'cancelada' or d.status = 'pendiente' or (d.status = 'cerrada' and app.clock() > d.closed_at + interval '7 days') then raise exception 'jornada_cerrada'; end if;
  if p_status is null or p_status not in ('valido', 'no_valido', 'anulado') or a.status = 'en_curso' or (p_status = 'valido' and a.drive_ms is null)
     or (d.status = 'cerrada' and (p_status = 'anulado' or a.drive_ms is null)) then raise exception 'estado_no_valido'; end if;
  update public.league_attempts set status = p_status where id = p_id;
  if d.status = 'cerrada' then
    -- El coche no se toca: desde entonces puede haber corrido o pasado por el taller.
    perform app.award_from(d, l.config, app.clock());
    return;
  end if;
  -- Si sus daños ya estaban aplicados y el coche sigue sin tocar, se rehace la cuenta.
  select * into e from public.league_entries where day_id = d.id and user_id = a.user_id;
  if e.settled and e.car_id is not null then
    update public.league_cars c set wear = e.wear_start
     where c.league_id = d.league_id and c.user_id = a.user_id and c.car_id = e.car_id and c.repair_until is null
       and not exists (select 1 from public.league_log g where g.league_id = d.league_id and g.user_id = a.user_id and g.car_id = e.car_id
                        and g.kind in ('taller', 'mejora') and g.created_at >= d.opened_at and g.created_at >= a.started_at);
    if found then update public.league_entries set settled = false where day_id = d.id and user_id = a.user_id; end if;
  end if;
  -- Un voto dado con los intentos completos deja de valer si a alguien se le devuelve uno.
  if p_status = 'anulado' then delete from public.league_votes where day_id = d.id; end if;
  perform app.league_tick(d.league_id);
end $$;

----------------------------------------------------------------------- Votación por mayoría
-- Con unanimidad, como siempre: todos acaban y todos dicen que sí. Con mayoría, más de la mitad de quienes participan ha acabado y dice que sí,
-- nadie está corriendo y han pasado las primeras horas del día: quien llegue por la tarde cuenta con al menos hasta el mediodía de Madrid.
create function app.vote_passes(p_day public.league_days, p_config jsonb, p_at timestamptz) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare total int; yes int;
begin
  select count(*), count(*) filter (where v.yes) into total, yes
    from public.league_entries e left join public.league_votes v on v.day_id = e.day_id and v.user_id = e.user_id where e.day_id = p_day.id;
  if total = 0 then return false; end if;
  if coalesce(p_config ->> 'vote', 'todos') = 'mayoria' then
    return yes * 2 > total and p_at >= p_day.closes_at - interval '12 hours'
       and not exists (select 1 from public.league_attempts where day_id = p_day.id and status = 'en_curso' and started_at > p_at - interval '15 minutes');
  end if;
  return yes = total and not exists (select 1 from public.league_entries where day_id = p_day.id and not app.day_done(p_day.id, user_id));
end $$;

-- La siguiente se abre ya, pero cierra en su propia fecha: adelantar nunca acorta un día ni se salta ninguno.
create function app.advance(p_day public.league_days, p_config jsonb, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare nxt public.league_days;
begin
  perform app.close_day(p_day, p_config, 'votacion', p_at);
  select * into nxt from public.league_days where league_id = p_day.league_id and status = 'pendiente' order by n limit 1;
  if found then perform app.open_day(nxt, p_at); end if;
end $$;

create or replace function public.league_vote(p_day uuid, p_yes boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare l public.leagues; d public.league_days; t timestamptz;
begin
  if p_yes is null then raise exception 'estado_no_valido'; end if;
  l := app.my_league(app.day_league(p_day));
  t := app.clock();
  select * into d from public.league_days where id = p_day;
  if d.status <> 'abierta' or t >= d.closes_at then raise exception 'jornada_cerrada'; end if;
  if not exists (select 1 from public.league_entries where day_id = d.id and user_id = auth.uid()) then raise exception 'no_participa'; end if;
  if coalesce(l.config ->> 'vote', 'todos') = 'mayoria' then
    if not app.day_done(d.id, auth.uid()) then raise exception 'faltan_intentos'; end if;
  elsif exists (select 1 from public.league_entries where day_id = d.id and not app.day_done(d.id, user_id)) then raise exception 'faltan_intentos';
  end if;
  insert into public.league_votes (day_id, user_id, yes, voted_at) values (d.id, auth.uid(), p_yes, t)
  on conflict (day_id, user_id) do update set yes = excluded.yes, voted_at = excluded.voted_at;
  if not app.vote_passes(d, l.config, t) then return false; end if;
  perform app.advance(d, l.config, t);
  perform app.league_tick(l.id);
  return true;
end $$;

-- Igual que antes, salvo que una mayoría reunida por la mañana se aplica en cuanto llega su hora, sin que nadie vuelva a votar.
create or replace function app.league_tick(p_league uuid) returns public.leagues
language plpgsql security definer set search_path = '' as $$
declare l public.leagues; d public.league_days; t timestamptz; r record;
begin
  select * into l from public.leagues where id = p_league for update;
  if not found then raise exception 'sin_permiso' using errcode = '42501'; end if;
  t := app.clock();
  -- Coches que salen del taller, aunque nadie estuviera mirando.
  for r in select * from public.league_cars where league_id = l.id and repair_until <= t order by repair_until loop
    update public.league_cars set repair_parts = null, repair_from = null, repair_until = null,
           wear = wear || (select jsonb_object_agg(p, 0) from unnest(r.repair_parts) p)
     where league_id = l.id and user_id = r.user_id and car_id = r.car_id;
    insert into public.league_log (league_id, user_id, car_id, kind, detail, created_at)
    values (l.id, r.user_id, r.car_id, 'reparado', jsonb_build_object('parts', to_jsonb(r.repair_parts)), r.repair_until);
  end loop;
  while l.status = 'activa' loop
    select * into d from public.league_days where league_id = l.id and status = 'abierta';
    if not found then
      select * into d from public.league_days where league_id = l.id and status = 'pendiente' order by n limit 1;
      if not found then
        update public.leagues set status = 'finalizada', finished_at = t where id = l.id returning * into l;
        exit;
      end if;
      exit when t < d.starts_at;
      perform app.open_day(d, d.starts_at);
      continue;
    end if;
    if t < d.closes_at or (t < d.closes_at + interval '5 minutes' and exists (select 1 from public.league_attempts where day_id = d.id and status = 'en_curso' and started_at > d.closes_at - interval '15 minutes')) then
      for r in select user_id from public.league_entries where day_id = d.id and not settled loop
        if app.day_done(d.id, r.user_id) then perform app.settle(d, r.user_id, t); end if;
      end loop;
      if t < d.closes_at and l.config ->> 'vote' = 'mayoria' and app.vote_passes(d, l.config, t) then
        perform app.advance(d, l.config, t);
        continue;
      end if;
      exit;
    end if;
    perform app.close_day(d, l.config, 'horario', d.closes_at);
  end loop;
  return l;
end $$;

----------------------------------------------------------------------- Lo que ve cada cual
create function public.league_goals(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.leagues; d public.league_days; me uuid := auth.uid();
begin
  if not coalesce(app.is_member(app.league_group(p_league)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  l := app.league_tick(p_league);
  select x.* into d from public.league_days x join public.league_entries e on e.day_id = x.id and e.user_id = me where x.league_id = l.id and x.status = 'abierta';
  return jsonb_build_object(
    'goals', case when d.id is null or coalesce((l.config ->> 'goals')::int, 0) = 0 then '[]'::jsonb
      else (select jsonb_agg(jsonb_build_object('id', g.id, 'done', g.done)) from app.day_goals(d, l.config, me) g where g.applies) end,
    'full_days', app.full_days(l.id, me),
    'milestones', (select jsonb_agg(jsonb_build_object('at', m.at, 'item', m.item) order by m.at) from app.milestones() m));
end $$;

revoke execute on function app.day_goals(public.league_days, jsonb, uuid), app.milestones(), app.full_days(uuid, uuid), app.give_items(uuid),
  app.award_from(public.league_days, jsonb, timestamptz), app.vote_passes(public.league_days, jsonb, timestamptz), app.advance(public.league_days, jsonb, timestamptz),
  public.league_goals(uuid) from public, anon, authenticated;
grant execute on function public.league_goals(uuid) to authenticated;
