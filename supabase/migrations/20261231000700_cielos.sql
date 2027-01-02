-- Amanecer, nublado y niebla, en campeonatos y en el calendario de las ligas nuevas.
-- La luz no cambia el agarre: sigue siendo la misma carrera para todo el mundo.

alter table public.championship_stages drop constraint championship_stages_hour_check,
  add constraint championship_stages_hour_check check (hour in ('dia', 'amanecer', 'nublado', 'niebla', 'tarde', 'noche'));
alter table public.stage_attempts drop constraint stage_attempts_hour_check,
  add constraint stage_attempts_hour_check check (hour in ('dia', 'amanecer', 'nublado', 'niebla', 'tarde', 'noche'));
alter table public.league_days drop constraint league_days_hour_check,
  add constraint league_days_hour_check check (hour in ('dia', 'amanecer', 'nublado', 'niebla', 'tarde', 'noche'));

-- Cambia el sorteo de la luz: uno de cada diez días, niebla. Y se sortea aparte del orden de los tramos: en la
-- misma consulta, los dos random() eran el mismo número y las primeras jornadas salían siempre de día.
create or replace function public.create_league(p_group uuid, p_name text, p_days int, p_starts_on date, p_config jsonb default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare new_id uuid; cfg jsonb; today date := (app.clock() at time zone 'Europe/Madrid')::date;
begin
  if not coalesce(app.is_admin(p_group), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  cfg := app.league_config(p_config);
  if p_days is null or p_days not between 3 and least(60, (select count(*) from public.sprints)) then raise exception 'duracion_no_valida'; end if;
  if p_starts_on is null or p_starts_on not between today and today + 60 then raise exception 'fecha_no_valida'; end if;
  insert into public.leagues (group_id, name, starts_on, config, created_by) values (p_group, btrim(p_name), p_starts_on, cfg, auth.uid()) returning id into new_id;
  insert into public.league_days (league_id, n, on_date, sprint_id, condition, hour, starts_at, closes_at)
  select new_id, s.n, p_starts_on + (s.n - 1), s.id,
         case when random() * 100 < (cfg ->> 'wet')::int then 'mojado' else 'seco' end,
         case when s.dice < 0.4 then 'dia' when s.dice < 0.55 then 'nublado' when s.dice < 0.68 then 'amanecer' when s.dice < 0.81 then 'tarde' when s.dice < 0.91 then 'noche' else 'niebla' end,
         app.midnight(p_starts_on + (s.n - 1)), app.midnight(p_starts_on + s.n)
    from (select q.id, q.n, random() as dice from (select id, (row_number() over (order by random()))::int as n from public.sprints) q) s
   where s.n <= p_days;
  return new_id;
end $$;
