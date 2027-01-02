-- Nueve coches más y la repetición conjunta de cada jornada de liga.

insert into public.cars (id, name, category, max_speed, turbo) values
  ('peugiot-106-a', 'Peugiot 106 Rallie', 'Grupo A', 45, false),
  ('susuki-zwift-n2', 'Susuki Zwift N2', 'Grupo N', 46, false),
  ('renolt-klio-r3', 'Renolt Klio R3', 'Rally 3', 48, false),
  ('fort-fiexta-r2', 'Fort Fiexta R2', 'Rally 2', 55, true),
  ('fort-fokus-wrc', 'Fort Fokus WRC', 'WRC', 55, true),
  ('folkswagen-golz-gti', 'Folkswagen Golz GTI', 'Histórico', 46, false),
  ('fort-siera-cosword', 'Fort Siera Cosword', 'Histórico', 52, true),
  ('opol-manda-400', 'Opol Manda 400', 'Histórico', 50, false),
  ('bmv-m3-e36', 'BMV M3 E36', 'Grupo A', 53, false);

----------------------------------------------------------------------- Repetición de la jornada
-- Un recorrido por piloto y jornada: el de su mejor tiempo o, si no acabó ninguna vuelta, el de su último abandono.
create table public.league_replays (
  attempt_id uuid primary key references public.league_attempts (id) on delete cascade,
  data text not null check (octet_length(data) <= 400000),
  look jsonb not null default '{}' check (octet_length(look::text) < 600),
  created_at timestamptz not null default app.clock()
);
create index league_replays_age_idx on public.league_replays (created_at);
-- Sin ninguna política: solo se llega a ella por las dos funciones de abajo.
alter table public.league_replays enable row level security;
revoke all on public.league_replays from public, anon, authenticated;

create function public.save_league_replay(p_attempt uuid, p_data text, p_look jsonb default '{}') returns boolean
language plpgsql security definer set search_path = '' as $$
declare a public.league_attempts;
begin
  select * into a from public.league_attempts where id = p_attempt and user_id = auth.uid();
  if not found or not coalesce(app.is_member(app.league_group(app.day_league(a.day_id))), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  if a.status not in ('valido', 'revision', 'abandono') then raise exception 'estado_no_valido'; end if;
  if p_data is null or p_data !~ '^[0-9A-Za-z,:+/=-]+$' or octet_length(p_data) > 400000
     or p_look is null or jsonb_typeof(p_look) <> 'object' then raise exception 'repeticion_no_valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended(a.user_id::text || a.day_id::text, 0));
  if exists (
    select 1 from public.league_replays r join public.league_attempts b on b.id = r.attempt_id
     where b.user_id = a.user_id and b.day_id = a.day_id and b.id <> a.id and b.status in ('valido', 'revision', 'abandono')
       and case when b.total_ms is null then a.total_ms is null and b.n > a.n else a.total_ms is null or b.total_ms <= a.total_ms end) then
    return false;
  end if;
  delete from public.league_replays r using public.league_attempts b where b.id = r.attempt_id and b.user_id = a.user_id and b.day_id = a.day_id;
  -- El espacio gratuito es limitado: las repeticiones duran un mes; los tiempos, siempre.
  delete from public.league_replays where created_at < app.clock() - interval '30 days';
  insert into public.league_replays (attempt_id, data, look) values (a.id, p_data, p_look);
  return true;
end $$;

-- Con intentos por delante no se ve cómo pasan los demás: hay que haber gastado los tres, o que el día esté cerrado.
create function public.league_replay(p_day uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l uuid := app.day_league(p_day); d public.league_days;
begin
  if not coalesce(app.is_member(app.league_group(l)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  perform app.league_tick(l);
  select * into d from public.league_days where id = p_day;
  if d.status = 'pendiente' or (d.status = 'abierta' and not app.day_done(p_day, auth.uid())) then raise exception 'quedan_intentos'; end if;
  return (
    with seen as (
      select a.*, r.data, r.look, pr.display_name from public.league_replays r
        join public.league_attempts a on a.id = r.attempt_id join public.profiles pr on pr.id = a.user_id
       where a.day_id = p_day and a.status in ('valido', 'revision', 'abandono'))
    select jsonb_build_object(
      'day', jsonb_build_object('n', d.n, 'sprint_id', d.sprint_id, 'condition', d.condition, 'hour', d.hour, 'closed', d.status = 'cerrada'),
      'runs', coalesce((select jsonb_agg(jsonb_build_object('user_id', s.user_id, 'name', s.display_name, 'car_id', s.car_id, 'total_ms', s.total_ms,
                 'data', s.data, 'look', s.look) order by s.total_ms nulls last, s.submitted_at) from seen s), '[]'),
      'missing', coalesce((select jsonb_agg(pr.display_name order by pr.display_name) from public.league_entries e join public.profiles pr on pr.id = e.user_id
                  where e.day_id = p_day and not exists (select 1 from seen s where s.user_id = e.user_id)), '[]')));
end $$;

revoke execute on function public.save_league_replay(uuid, text, jsonb), public.league_replay(uuid) from public, anon, authenticated;
grant execute on function public.save_league_replay(uuid, text, jsonb), public.league_replay(uuid) to authenticated;
