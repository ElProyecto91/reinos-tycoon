
-- Juego limpio en las ligas:
--  · Un tiempo en revisión no puntúa ni cobra hasta que quien administra lo da por válido.
--  · Una jornada ya cerrada se puede corregir durante siete días; los créditos se ajustan con movimientos nuevos, sin borrar ninguno.
--  · La salida real se apunta en el servidor: repetir a escondidas el mismo intento deja rastro.
--  · En un campeonato publicado ya no se quitan ni se cambian tramos, así que nadie pierde sus tiempos.

----------------------------------------------------------------------- Solo puntúa lo válido
create or replace function app.day_ranking(p_day uuid)
returns table (pos int, tied int, user_id uuid, attempt_id uuid, car_id text, best_ms int, penalty_ms int, second_ms int, third_ms int, finished int, en_revision boolean)
language sql stable security definer set search_path = '' as $$
  with runs as (
    select a.*, row_number() over (partition by a.user_id order by a.total_ms, a.submitted_at, a.n) as k,
           count(*) over (partition by a.user_id) as done
      from public.league_attempts a where a.day_id = p_day and a.status = 'valido'
  ), flat as (
    select b.user_id, b.id, b.car_id, b.total_ms as t1, b.penalty_ms, s.total_ms as t2, t.total_ms as t3, b.done::int as done
      from runs b left join runs s on s.user_id = b.user_id and s.k = 2 left join runs t on t.user_id = b.user_id and t.k = 3
     where b.k = 1
  ), placed as (select f.*, rank() over (order by t1, t2 nulls last, t3 nulls last)::int as p from flat f)
  -- «en_revision»: tiene otro tiempo pendiente que podría cambiar su puesto.
  select p, (count(*) over (partition by p))::int, f.user_id, f.id, f.car_id, t1, f.penalty_ms, t2, t3, done,
         exists (select 1 from public.league_attempts x where x.day_id = p_day and x.user_id = f.user_id and x.status = 'revision' and x.total_ms < t1)
    from placed f order by p, f.user_id $$;

-- Los daños son los de la vuelta que cuenta. Si todas están en revisión, los de la mejor de ellas: el coche no se arregla solo por estar en duda.
create or replace function app.settle(p_day public.league_days, p_user uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.league_entries; best public.league_attempts;
begin
  select * into e from public.league_entries where day_id = p_day.id and user_id = p_user and not settled for update;
  if not found then return; end if;
  update public.league_entries set settled = true where day_id = p_day.id and user_id = p_user;
  if e.car_id is null then return; end if;
  select * into best from public.league_attempts
   where day_id = p_day.id and user_id = p_user and status in ('valido', 'revision')
   order by (status = 'revision'), total_ms, submitted_at, n limit 1;
  if not found then
    select * into best from public.league_attempts
     where day_id = p_day.id and user_id = p_user and status = 'abandono' order by n desc limit 1;
  end if;
  if not found or best.wear_end is null or best.wear_end = e.wear_start then return; end if;
  update public.league_cars set wear = best.wear_end where league_id = p_day.league_id and user_id = p_user and car_id = e.car_id;
  if found then
    insert into public.league_log (league_id, user_id, car_id, kind, detail, created_at)
    values (p_day.league_id, p_user, e.car_id, 'dano', jsonb_build_object('day', p_day.n, 'wear', best.wear_end), p_at);
  end if;
end $$;

----------------------------------------------------------------------- Reparto que se puede repetir
-- Apunta la diferencia entre lo que toca y lo ya pagado. La primera vez es el premio entero; si nada cambia, no escribe nada.
create function app.pay(p_day public.league_days, p_user uuid, p_kind text, p_key text, p_due int, p_detail jsonb, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare paid int; times int; base text := 'dia:' || p_day.n || ':' || p_key;
begin
  select coalesce(sum(amount), 0), count(*) into paid, times from public.league_credits
   where league_id = p_day.league_id and user_id = p_user and (key = base or key like base || ':ajuste:%');
  if p_due = paid then return; end if;
  insert into public.league_credits (league_id, user_id, day_id, key, kind, amount, detail, created_at)
  values (p_day.league_id, p_user, p_day.id, case when times = 0 then base else base || ':ajuste:' || times end, p_kind, p_due - paid,
          p_detail || case when times > 0 or p_due = 0 then '{"fix":true}'::jsonb else '{}'::jsonb end, p_at)
  on conflict do nothing;
end $$;

create function app.award_day(p_day public.league_days, p_config jsonb, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; prize int; extra int;
begin
  for r in select e.user_id, k.pos, k.tied, k.best_ms, coalesce(k.finished, 0) as finished
             from public.league_entries e left join app.day_ranking(p_day.id) k on k.user_id = e.user_id
            where e.day_id = p_day.id order by e.user_id loop
    -- Empate total: se suman los premios de los puestos ocupados y se reparten a partes iguales, sin decimales.
    prize := 0;
    if r.pos is not null then
      select coalesce(sum((p_config -> 'prizes' ->> (k - 1))::int), 0) / r.tied into prize from generate_series(r.pos, r.pos + r.tied - 1) k;
    end if;
    extra := case when r.finished >= 3 then (p_config ->> 'bonus')::int else 0 end;
    perform app.pay(p_day, r.user_id, 'puesto', 'puesto', prize, jsonb_build_object('day', p_day.n) || case when r.pos is null then '{}' else jsonb_build_object('pos', r.pos, 'tied', r.tied) end, p_at);
    perform app.pay(p_day, r.user_id, 'participacion', 'tres', extra, jsonb_build_object('day', p_day.n), p_at);
    update public.league_entries set pos = r.pos, best_ms = r.best_ms,
           points = case when r.pos is null then 0 else coalesce((p_config -> 'points' ->> (r.pos - 1))::int, 0) end,
           credits = case when r.pos is null then null else prize + extra end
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
end $$;

-- Con la jornada abierta, como siempre. Ya cerrada, durante siete días se puede dar por bueno o rechazar un tiempo
-- (devolver el intento no: ya no hay cuándo correrlo) y se rehacen puestos, puntos y créditos.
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
    perform app.award_day(d, l.config, app.clock());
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

----------------------------------------------------------------------- La salida real
alter table public.league_attempts add column went_at timestamptz;

-- El juego avisa al ponerse el semáforo en verde. Solo cuenta la primera vez.
create function public.league_go(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.league_attempts where id = p_id and user_id = auth.uid()) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  update public.league_attempts set went_at = app.clock() where id = p_id and user_id = auth.uid() and status = 'en_curso' and went_at is null;
  return found;
end $$;

-- Igual que antes, salvo el reloj: con la salida apuntada, el envío tiene que llegar poco después de la meta.
create or replace function public.league_submit(p_id uuid, p_drive_ms int, p_penalty_ms int, p_splits_ms int[], p_flags text[] default '{}', p_wear jsonb default null) returns text
language plpgsql security definer set search_path = '' as $$
declare a public.league_attempts; d public.league_days; l public.leagues; sp public.sprints; vmax numeric; t timestamptz; elapsed numeric; went numeric;
  bad text[] := '{}'; v_flags text[]; v_wear jsonb; v_ok boolean; new_status text;
begin
  select * into a from public.league_attempts where id = p_id and user_id = auth.uid();
  if not found or not coalesce(app.is_member(app.league_group(app.day_league(a.day_id))), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  l := app.league_tick(app.day_league(a.day_id));
  select * into a from public.league_attempts where id = p_id;
  if a.status <> 'en_curso' then
    if a.drive_ms = p_drive_ms and a.penalty_ms = p_penalty_ms then return a.status; end if;
    if a.status = 'no_terminado' then raise exception 'fuera_de_plazo'; end if;
    raise exception 'intento_ya_enviado';
  end if;
  if p_drive_ms is null or p_penalty_ms is null or p_drive_ms <= 0 or p_penalty_ms < 0 or p_penalty_ms > 3600000 then raise exception 'tiempos_no_validos'; end if;
  t := app.clock();
  select * into d from public.league_days where id = a.day_id;
  select * into sp from public.sprints where id = d.sprint_id;
  -- Las mejoras no suben la punta; el margen cubre las bajadas.
  select max_speed into vmax from public.cars where id = a.car_id;
  if coalesce(cardinality(p_splits_ms), 0) <> sp.splits then bad := bad || 'recorrido_incompleto'::text;
  else
    if exists (select 1 from generate_subscripts(p_splits_ms, 1) i where p_splits_ms[i] is null or p_splits_ms[i] <= coalesce(p_splits_ms[i - 1], 0)) then bad := bad || 'parciales_desordenados'::text; end if;
    if abs(p_splits_ms[sp.splits] - p_drive_ms) > 20 then bad := bad || 'tiempo_incoherente'::text; end if;
  end if;
  if p_drive_ms < sp.length_m / vmax * 1000 then bad := bad || 'tiempo_imposible'::text; end if;
  elapsed := extract(epoch from (t - a.started_at)) * 1000;
  if elapsed + 1000 < p_drive_ms then bad := bad || 'reloj_acelerado'::text; end if;
  v_flags := coalesce((select array_agg(left(f, 40)) from unnest(p_flags[1:10]) f), '{}');
  went := extract(epoch from (t - a.went_at)) * 1000;
  -- Con mala cobertura el aviso de salida puede perderse o llegar tarde: no invalida, pero alguien tiene que mirarlo.
  if went is null or went + 5000 < p_drive_ms then v_flags := v_flags || 'salida_sin_confirmar'::text; end if;
  if elapsed > p_drive_ms + 15 * 60000 or went > p_drive_ms + 30000 then v_flags := v_flags || 'envio_tardio'::text; end if;
  if p_drive_ms < sp.ref_ms * 0.75 then v_flags := v_flags || 'tiempo_sospechoso'::text; end if;
  if l.config ->> 'damage' <> 'no' then
    select m.wear, m.ok into v_wear, v_ok from app.merge_wear(a.wear_start, p_wear) m;
    if not v_ok then v_flags := v_flags || 'danos_incoherentes'::text; end if;
    -- Con esos daños las reglas no dejaban llegar a meta.
    if app.broken(l.config, v_wear) then bad := bad || 'averiado'::text; end if;
  end if;
  new_status := case when cardinality(bad) > 0 then 'no_valido' when cardinality(v_flags) > 0 then 'revision' else 'valido' end;
  update public.league_attempts set drive_ms = p_drive_ms, penalty_ms = p_penalty_ms, splits_ms = p_splits_ms, wear_end = v_wear,
         flags = bad || v_flags, status = new_status, submitted_at = t where id = p_id;
  -- Si era el último, aquí mismo se aplican los daños (y se cierra el día si ya tocaba).
  perform app.league_tick(l.id);
  return new_status;
end $$;

----------------------------------------------------------------------- Repetición: la que cuenta y, aparte, la que está en duda
create or replace function public.save_league_replay(p_attempt uuid, p_data text, p_look jsonb default '{}') returns boolean
language plpgsql security definer set search_path = '' as $$
declare a public.league_attempts;
begin
  select * into a from public.league_attempts where id = p_attempt and user_id = auth.uid();
  if not found or not coalesce(app.is_member(app.league_group(app.day_league(a.day_id))), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if a.status not in ('valido', 'revision', 'abandono') then raise exception 'estado_no_valido'; end if;
  if p_data is null or p_data !~ '^[0-9A-Za-z,:+/=-]+$' or octet_length(p_data) > 400000
     or p_look is null or jsonb_typeof(p_look) <> 'object' then raise exception 'repeticion_no_valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(a.user_id::text || a.day_id::text, 0));
  -- Se guarda una de cada clase, para que un tiempo en duda no borre el recorrido del que vale.
  if exists (
    select 1 from public.league_replays r join public.league_attempts b on b.id = r.attempt_id
     where b.user_id = a.user_id and b.day_id = a.day_id and b.id <> a.id and b.status in ('valido', 'revision', 'abandono')
       and (b.status = 'revision') = (a.status = 'revision')
       and case when b.total_ms is null then a.total_ms is null and b.n > a.n else a.total_ms is null or b.total_ms <= a.total_ms end) then
    return false;
  end if;
  delete from public.league_replays r using public.league_attempts b
   where b.id = r.attempt_id and b.user_id = a.user_id and b.day_id = a.day_id
     and (b.status not in ('valido', 'revision', 'abandono') or (b.status = 'revision') = (a.status = 'revision'));
  -- El espacio gratuito es limitado: las repeticiones duran un mes; los tiempos, siempre.
  delete from public.league_replays where created_at < app.clock() - interval '30 days';
  insert into public.league_replays (attempt_id, data, look) values (a.id, p_data, p_look);
  return true;
end $$;

create or replace function public.league_replay(p_day uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l uuid := app.day_league(p_day); d public.league_days;
begin
  if not coalesce(app.is_member(app.league_group(l)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  perform app.league_tick(l);
  select * into d from public.league_days where id = p_day;
  if d.status = 'pendiente' or (d.status = 'abierta' and not app.day_done(p_day, auth.uid())) then raise exception 'quedan_intentos'; end if;
  return (
    with seen as (
      select distinct on (a.user_id) a.*, r.data, r.look, pr.display_name from public.league_replays r
        join public.league_attempts a on a.id = r.attempt_id join public.profiles pr on pr.id = a.user_id
       where a.day_id = p_day and a.status in ('valido', 'revision', 'abandono')
       order by a.user_id, case a.status when 'valido' then 0 when 'revision' then 1 else 2 end, a.total_ms, a.n desc)
    select jsonb_build_object(
      'day', jsonb_build_object('n', d.n, 'sprint_id', d.sprint_id, 'condition', d.condition, 'hour', d.hour, 'closed', d.status = 'cerrada'),
      'runs', coalesce((select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', s.display_name, 'car_id', s.car_id, 'total_ms', s.total_ms, 'review', s.status = 'revision',
                 'data', s.data, 'look', s.look) order by (s.status = 'revision'), s.total_ms nulls last, s.submitted_at) from seen s), '[]'),
      'missing', coalesce((select jsonb_agg(pr.display_name order by pr.display_name) from public.league_entries e join public.profiles pr on pr.id = e.user_id
                  where e.day_id = p_day and not exists (select 1 from seen s where s.user_id = e.user_id)), '[]')));
end $$;

----------------------------------------------------------------------- Campeonatos: el recorrido queda fijo al publicarse
drop policy cs_admin on public.championship_stages;
create policy cs_admin on public.championship_stages for all to authenticated
  using (app.is_admin(app.champ_group(championship_id))
         and exists (select 1 from public.championships c where c.id = championship_id and c.status = 'borrador'))
  with check (app.is_admin(app.champ_group(championship_id))
         and exists (select 1 from public.championships c where c.id = championship_id and c.status = 'borrador'));

----------------------------------------------------------------------- Permisos
revoke execute on function app.pay(public.league_days, uuid, text, text, int, jsonb, timestamptz), app.award_day(public.league_days, jsonb, timestamptz),
  public.league_go(uuid) from public, anon, authenticated;
grant execute on function public.league_go(uuid) to authenticated;

-- Tiempos que esperan una decisión, por jornada, mientras aún se puede tomar. Lo ve toda la sala.
create function public.league_pending(p_league uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(app.is_member(app.league_group(p_league)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('day_id', x.id, 'n', x.n, 'count', x.k) order by x.n), '[]') from (
    select d.id, d.n, count(*) as k from public.league_days d join public.league_attempts a on a.day_id = d.id and a.status = 'revision'
     where d.league_id = p_league and (d.status = 'abierta' or d.closed_at > app.clock() - interval '7 days') group by d.id, d.n) x);
end $$;
revoke execute on function public.league_pending(uuid) from public, anon, authenticated;
grant execute on function public.league_pending(uuid) to authenticated;
