-- Rally Canarias · panel de quien es dueño del juego: quién está jugando, cuánto, y qué salas hay.
-- Solo se apunta lo que hace una cuenta dentro del juego: ni dirección IP, ni lugar, ni dispositivo.

create table app.presence (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  seen_at timestamptz not null,
  doing text not null,
  stage_id text,
  car_id text,
  run_at timestamptz
);
-- Un renglón por persona y día. Se borra a los 90 días.
create table app.play_days (
  user_id uuid not null references public.profiles (id) on delete cascade,
  on_date date not null,
  seconds int not null default 0,
  runs int not null default 0,
  primary key (user_id, on_date)
);
alter table app.presence enable row level security;
alter table app.play_days enable row level security;

-- El juego avisa una vez por minuto mientras está a la vista. El tiempo lo cuenta el servidor.
create function public.ping(p_doing text, p_stage text default null, p_car text default null, p_run boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); t timestamptz := app.clock(); today date := (app.clock() at time zone 'Atlantic/Canary')::date;
  prev app.presence; gap int := 0; run int := 0;
  stage text := case when p_stage ~ '^[a-z0-9-]{1,60}$' then p_stage end;
  car text := case when p_car ~ '^[a-z0-9-]{1,60}$' then p_car end;
begin
  if me is null then raise exception 'sin_sesion' using errcode = '42501'; end if;
  if p_doing is null or p_doing not in ('menu', 'garaje', 'carrera', 'repeticion') then raise exception 'estado_no_valido'; end if;
  insert into app.presence (user_id, seen_at, doing) values (me, t, p_doing) on conflict (user_id) do nothing;
  select * into prev from app.presence where user_id = me for update;
  gap := greatest(0, extract(epoch from t - prev.seen_at)::int);
  if p_run and (prev.run_at is null or prev.run_at < t - interval '10 seconds') then run := 1; end if;
  -- Avisos repetidos: no se escribe nada.
  if run = 0 and gap between 1 and 9 and (prev.doing, prev.stage_id, prev.car_id) is not distinct from (p_doing, stage, car) then return; end if;
  update app.presence set seen_at = t, doing = p_doing, stage_id = stage, car_id = car, run_at = case when run = 1 then t else run_at end where user_id = me;
  -- Más de dos minutos y medio sin avisar es que se había ido.
  if gap > 150 then gap := 0; end if;
  insert into app.play_days as d (user_id, on_date, seconds, runs) values (me, today, gap, run)
  on conflict (user_id, on_date) do update set seconds = d.seconds + excluded.seconds, runs = d.runs + excluded.runs;
  delete from app.play_days where user_id = me and on_date < today - 90;
end $$;

create function public.admin_overview() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t timestamptz := app.clock(); today date := (app.clock() at time zone 'Atlantic/Canary')::date;
begin
  if not public.can_create_group() then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return jsonb_build_object(
    'now', t,
    'accounts', (select count(*) from public.profiles),
    'players', (select coalesce(jsonb_agg(to_jsonb(x) order by x.seen_at desc nulls last, x.created_at desc), '[]') from (
      select p.id, p.display_name as name, p.created_at, s.seen_at, s.doing, s.stage_id, s.car_id,
             coalesce(s.seen_at > t - interval '150 seconds', false) as online,
             exists (select 1 from public.app_admins a where a.user_id = p.id) as owner,
             coalesce(d.seconds_today, 0) as seconds_today, coalesce(d.runs_today, 0) as runs_today,
             coalesce(d.seconds_week, 0) as seconds_week, coalesce(d.runs_week, 0) as runs_week,
             (select coalesce(jsonb_agg(g.name order by m.joined_at), '[]') from public.group_members m join public.private_groups g on g.id = m.group_id where m.user_id = p.id) as rooms
        from public.profiles p
        left join app.presence s on s.user_id = p.id
        left join lateral (
          select sum(seconds) filter (where on_date = today) as seconds_today, sum(runs) filter (where on_date = today) as runs_today,
                 sum(seconds) as seconds_week, sum(runs) as runs_week
            from app.play_days where user_id = p.id and on_date > today - 7) d on true
       order by s.seen_at desc nulls last, p.created_at desc limit 500) x),
    -- Carreras hechas dentro de una sala: ligas, campeonatos y entrenamientos enviados.
    'results', (select coalesce(jsonb_agg(to_jsonb(x) order by x.at desc), '[]') from (
      select * from (
        select a.id, p.display_name as name, d.sprint_id as stage_id, a.car_id, a.status, a.total_ms, coalesce(a.submitted_at, a.started_at) as at, l.name as place, 'liga' as kind
          from public.league_attempts a join public.league_days d on d.id = a.day_id join public.leagues l on l.id = d.league_id join public.profiles p on p.id = a.user_id
         order by coalesce(a.submitted_at, a.started_at) desc limit 40) a1
      union all
      select * from (
        select a.id, p.display_name, a.stage_id, a.car_id, a.status, a.total_ms, coalesce(a.submitted_at, a.started_at), coalesce(c.name, g.name),
               case when c.id is null then 'entrenamiento' else 'campeonato' end
          from public.stage_attempts a join public.private_groups g on g.id = a.group_id join public.profiles p on p.id = a.user_id
          left join public.championship_stages cs on cs.id = a.championship_stage_id left join public.championships c on c.id = cs.championship_id
         order by coalesce(a.submitted_at, a.started_at) desc limit 40) a2
      order by at desc limit 40) x),
    'rooms', (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') from (
      select g.id, g.name, g.created_at, (select p.display_name from public.profiles p where p.id = g.created_by) as host,
             (select count(*) from public.group_members m where m.group_id = g.id) as members, g.max_members,
             (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'status', l.status) order by l.created_at desc), '[]') from public.leagues l where l.group_id = g.id) as leagues,
             (select count(*) from public.championships c where c.group_id = g.id and c.status <> 'borrador') as championships
        from public.private_groups g order by g.created_at desc limit 200) x));
end $$;

-- El código de dueño también vale para quien ya tenía cuenta. En ese caso no hay sala a la que ir.
create or replace function public.redeem_invitation(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'sin_sesion' using errcode = '42501'; end if;
  update app.founder_codes set used_at = now()
   where code_hash = app.hash(p_code) and used_at is null and expires_at > now();
  if found then
    insert into public.app_admins (user_id) values (auth.uid()) on conflict do nothing;
    return null;
  end if;
  return app.redeem_for(p_code, auth.uid());
end $$;

----------------------------------------------------------------------- Permisos
revoke all on app.presence, app.play_days from public, anon, authenticated;
revoke execute on function public.ping(text, text, text, boolean), public.admin_overview() from public, anon, authenticated;
grant execute on function public.ping(text, text, text, boolean), public.admin_overview() to authenticated;
