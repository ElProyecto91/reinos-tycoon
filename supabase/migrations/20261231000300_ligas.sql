-- Rally Canarias · ligas: un tramo corto al día, tres intentos, taller en tiempo real, créditos, mejoras y votación.
-- Nada se escribe directamente: todas las reglas están en funciones que bloquean la fila de la liga, así que
-- dos peticiones a la vez se atienden una detrás de otra. No hay tareas programadas: cada consulta u operación
-- pone la liga al día (app.league_tick) según el reloj del servidor, y el resultado no depende de cuándo se haga.

alter table public.cars add column turbo boolean not null default true;
update public.cars set turbo = false where id in ('citroem-saxo-n2', 'bmv-m3-e30');

create table public.sprints (
  id text primary key,
  stage_id text not null references public.stages (id),
  length_m numeric not null check (length_m > 0),
  splits int not null check (splits > 0),
  -- Tiempo del piloto automático; sirve para señalar marcas sospechosas.
  ref_ms int not null check (ref_ms > 0)
);

create table public.leagues (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.private_groups (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 3 and 60),
  status text not null default 'activa' check (status in ('activa', 'finalizada', 'cancelada')),
  starts_on date not null,
  config jsonb not null,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index leagues_group_idx on public.leagues (group_id);

create table public.league_days (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues (id) on delete cascade,
  n int not null check (n > 0),
  on_date date not null,
  sprint_id text not null references public.sprints (id),
  condition text not null check (condition in ('seco', 'mojado')),
  hour text not null check (hour in ('dia', 'tarde', 'noche')),
  status text not null default 'pendiente' check (status in ('pendiente', 'abierta', 'cerrada')),
  -- La liga entera va con la hora de Madrid, con sus cambios de verano e invierno.
  starts_at timestamptz not null,
  closes_at timestamptz not null check (closes_at > starts_at),
  opened_at timestamptz,
  closed_at timestamptz,
  closed_by text check (closed_by in ('votacion', 'horario')),
  unique (league_id, n),
  unique (league_id, on_date)
);
-- Nunca dos jornadas abiertas a la vez, pase lo que pase en las funciones.
create unique index league_one_open_day on public.league_days (league_id) where status = 'abierta';

create table public.league_players (
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  active boolean not null default true,
  extras text[] not null default '{}',
  joined_at timestamptz not null default now(),
  primary key (league_id, user_id)
);

create table public.league_cars (
  league_id uuid not null,
  user_id uuid not null,
  car_id text not null references public.cars (id),
  wear jsonb not null default app.new_wear(),
  levels jsonb not null default '{}',
  repair_parts text[],
  repair_from timestamptz,
  repair_until timestamptz,
  primary key (league_id, user_id, car_id),
  foreign key (league_id, user_id) references public.league_players (league_id, user_id) on delete cascade,
  check ((repair_parts is null) = (repair_until is null) and (repair_from is null) = (repair_until is null))
);

-- Quién participa en cada jornada (foto al abrirla) y, al cerrarla, cómo quedó.
create table public.league_entries (
  day_id uuid not null references public.league_days (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  car_id text references public.cars (id),
  wear_start jsonb,
  levels jsonb,
  settled boolean not null default false,
  pos int,
  points int,
  credits int,
  best_ms int,
  primary key (day_id, user_id)
);

create table public.league_attempts (
  id uuid primary key default gen_random_uuid(),
  day_id uuid not null references public.league_days (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  n int not null check (n > 0),
  car_id text not null references public.cars (id),
  tyre text not null check (tyre in ('asfalto', 'mixto', 'lluvia')),
  status text not null default 'en_curso' check (status in ('en_curso', 'valido', 'revision', 'no_valido', 'no_terminado', 'abandono', 'anulado')),
  -- Pieza que dejó el coche parado, o 'accidente'.
  cause text,
  drive_ms int check (drive_ms > 0),
  penalty_ms int check (penalty_ms >= 0),
  total_ms int generated always as (drive_ms + penalty_ms) stored,
  splits_ms int[],
  flags text[] not null default '{}',
  wear_start jsonb not null,
  wear_end jsonb,
  started_at timestamptz not null,
  submitted_at timestamptz,
  unique (day_id, user_id, n)
);
create index league_attempts_user_idx on public.league_attempts (user_id);

create table public.league_votes (
  day_id uuid not null references public.league_days (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  yes boolean not null,
  voted_at timestamptz not null default now(),
  primary key (day_id, user_id)
);

-- El saldo es la suma de los movimientos. La clave impide cobrar o pagar dos veces lo mismo.
create table public.league_credits (
  id bigint generated always as identity primary key,
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  day_id uuid references public.league_days (id) on delete cascade,
  key text not null,
  kind text not null check (kind in ('puesto', 'participacion', 'mejora', 'estetica')),
  amount int not null check (amount <> 0),
  detail jsonb not null default '{}',
  created_at timestamptz not null,
  unique (league_id, user_id, key)
);

-- Libro del garaje: daños, reparaciones y mejoras de cada coche.
create table public.league_log (
  id bigint generated always as identity primary key,
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  car_id text not null references public.cars (id),
  kind text not null check (kind in ('dano', 'taller', 'reparado', 'mejora')),
  detail jsonb not null default '{}',
  created_at timestamptz not null
);
create index league_log_idx on public.league_log (league_id, user_id, id desc);

----------------------------------------------------------------------- Lectura: solo quien está en la sala
create function app.league_group(l uuid) returns uuid language sql stable security definer set search_path = '' as
$$ select group_id from public.leagues where id = l $$;
create function app.day_league(d uuid) returns uuid language sql stable security definer set search_path = '' as
$$ select league_id from public.league_days where id = d $$;

do $$
declare t text;
begin
  foreach t in array array['sprints','leagues','league_days','league_players','league_cars','league_entries','league_attempts','league_votes','league_credits','league_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
create policy leer on public.sprints for select to authenticated using (true);
create policy leer on public.leagues for select to authenticated using (app.is_member(group_id));
create policy leer on public.league_days for select to authenticated using (app.is_member(app.league_group(league_id)));
create policy leer on public.league_players for select to authenticated using (app.is_member(app.league_group(league_id)));
create policy leer on public.league_entries for select to authenticated using (app.is_member(app.league_group(app.day_league(day_id))));
create policy leer on public.league_attempts for select to authenticated using (app.is_member(app.league_group(app.day_league(day_id))));
create policy leer on public.league_votes for select to authenticated using (app.is_member(app.league_group(app.day_league(day_id))));
-- Garaje, saldo y movimientos: solo los propios.
create policy leer on public.league_cars for select to authenticated using (user_id = auth.uid() and app.is_member(app.league_group(league_id)));
create policy leer on public.league_credits for select to authenticated using (user_id = auth.uid() and app.is_member(app.league_group(league_id)));
create policy leer on public.league_log for select to authenticated using (user_id = auth.uid() and app.is_member(app.league_group(league_id)));

----------------------------------------------------------------------- Reglas configurables
-- Reloj de las ligas. Las pruebas lo sustituyen para viajar en el tiempo.
create function app.clock() returns timestamptz language sql volatile set search_path = '' as $$ select clock_timestamp() $$;

create function app.midnight(d date) returns timestamptz language sql stable set search_path = '' as
$$ select d::timestamp at time zone 'Europe/Madrid' $$;

create function app.league_defaults() returns jsonb language sql immutable set search_path = '' as $$
  select '{"prizes":[500,350,250,150,100],"bonus":25,"points":[25,18,15,12,10,8,6,4,2,1],
           "repair":{"leve":5,"moderado":15,"importante":30,"grave":45,"critico":60},
           "costs":[100,250,500],"max_levels":10,"start_levels":2,"level_days":2,"garage":2,"damage":"reales","retire":"no","wet":25}'::jsonb $$;

create function app.is_int(v jsonb, lo int, hi int) returns boolean language sql immutable set search_path = '' as
$$ select coalesce(jsonb_typeof(v) = 'number' and v::numeric = trunc(v::numeric) and v::numeric between lo and hi, false) $$;

create function app.league_config(p jsonb) returns jsonb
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
          and coalesce(c ->> 'damage' in ('no', 'leves', 'reales'), false) and coalesce(c ->> 'retire' in ('no', 'roto', 'critico'), false)) then raise exception 'reglas_no_validas'; end if;
  return c;
end $$;

-- Minutos de taller de una pieza. «Importante» es la mitad baja de la banda grave (51-75 %).
create function app.repair_minutes(c jsonb, worn int) returns int language sql immutable set search_path = '' as $$
  select (c -> 'repair' ->> case when worn <= 30 then 'leve' when worn <= 50 then 'moderado' when worn <= 62 then 'importante' when worn <= 75 then 'grave' else 'critico' end)::int $$;

-- Daño de una pieza vital con el que el coche no puede seguir ni tomar la salida; nulo si la liga no lo usa.
create function app.retire_limit(c jsonb) returns int language sql immutable set search_path = '' as
$$ select case when c ->> 'damage' = 'no' then null when c ->> 'retire' = 'roto' then 100 when c ->> 'retire' = 'critico' then 76 end $$;

create function app.broken(c jsonb, w jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(exists (select 1 from unnest(array['motor','transmision','suspension_del','suspension_tra','direccion','radiador']) p where (w ->> p)::int >= app.retire_limit(c)), false) $$;

-- Tope de niveles por coche: sube con el calendario, igual para todos, y así ganar los primeros días no decide la liga.
create function app.level_cap(c jsonb, day int) returns int language sql immutable set search_path = '' as $$
  select least((c ->> 'max_levels')::int, (c ->> 'start_levels')::int + (greatest(day, 1) - 1) / (c ->> 'level_days')::int) $$;

create function app.level_sum(l jsonb) returns int language sql immutable set search_path = '' as
$$ select coalesce(sum(value::int), 0)::int from jsonb_each_text(coalesce(l, '{}')) $$;

create function app.balance(l uuid, u uuid) returns int language sql stable security definer set search_path = '' as
$$ select coalesce(sum(amount), 0)::int from public.league_credits where league_id = l and user_id = u $$;

----------------------------------------------------------------------- Clasificación del día
-- Mejor tiempo; a igualdad, segundo y tercero. Quien siga empatado comparte puesto.
create function app.day_ranking(p_day uuid)
returns table (pos int, tied int, user_id uuid, attempt_id uuid, car_id text, best_ms int, penalty_ms int, second_ms int, third_ms int, finished int, en_revision boolean)
language sql stable security definer set search_path = '' as $$
  with runs as (
    select a.*, row_number() over (partition by a.user_id order by a.total_ms, a.submitted_at, a.n) as k,
           count(*) over (partition by a.user_id) as done
      from public.league_attempts a where a.day_id = p_day and a.status in ('valido', 'revision')
  ), flat as (
    select b.user_id, b.id, b.car_id, b.total_ms as t1, b.penalty_ms, s.total_ms as t2, t.total_ms as t3, b.done::int as done, b.status = 'revision' as rev
      from runs b left join runs s on s.user_id = b.user_id and s.k = 2 left join runs t on t.user_id = b.user_id and t.k = 3
     where b.k = 1
  ), placed as (select f.*, rank() over (order by t1, t2 nulls last, t3 nulls last)::int as p from flat f)
  select p, (count(*) over (partition by p))::int, user_id, id, car_id, t1, penalty_ms, t2, t3, done, rev from placed order by p, user_id $$;

----------------------------------------------------------------------- Ciclo diario
-- Aplica al coche los daños de la mejor vuelta, y solo esos.
create function app.settle(p_day public.league_days, p_user uuid, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare e public.league_entries; best public.league_attempts;
begin
  select * into e from public.league_entries where day_id = p_day.id and user_id = p_user and not settled for update;
  if not found then return; end if;
  update public.league_entries set settled = true where day_id = p_day.id and user_id = p_user;
  if e.car_id is null then return; end if;
  select * into best from public.league_attempts
   where day_id = p_day.id and user_id = p_user and status in ('valido', 'revision') order by total_ms, submitted_at, n limit 1;
  if not found then
    -- Sin ninguna vuelta válida, quien abandonó se lleva el coche como quedó la última vez.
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

create function app.open_day(p_day public.league_days, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.league_days set status = 'abierta', opened_at = p_at where id = p_day.id;
  insert into public.league_entries (day_id, user_id)
  select p_day.id, p.user_id from public.league_players p
    join public.leagues l on l.id = p.league_id
    join public.group_members m on m.group_id = l.group_id and m.user_id = p.user_id
   where p.league_id = p_day.league_id and p.active
  on conflict do nothing;
end $$;

create function app.close_day(p_day public.league_days, p_config jsonb, p_how text, p_at timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; prize int; pts int;
begin
  update public.league_attempts set status = 'no_terminado' where day_id = p_day.id and status = 'en_curso';
  for r in select user_id from public.league_entries where day_id = p_day.id and not settled order by user_id loop
    perform app.settle(p_day, r.user_id, p_at);
  end loop;
  for r in select * from app.day_ranking(p_day.id) loop
    -- Empate total: se suman los premios de los puestos ocupados y se reparten a partes iguales, sin decimales.
    select coalesce(sum((p_config -> 'prizes' ->> (k - 1))::int), 0) / r.tied into prize from generate_series(r.pos, r.pos + r.tied - 1) k;
    pts := coalesce((p_config -> 'points' ->> (r.pos - 1))::int, 0);
    if prize > 0 then
      insert into public.league_credits (league_id, user_id, day_id, key, kind, amount, detail, created_at)
      values (p_day.league_id, r.user_id, p_day.id, 'dia:' || p_day.n || ':puesto', 'puesto', prize, jsonb_build_object('day', p_day.n, 'pos', r.pos, 'tied', r.tied), p_at)
      on conflict do nothing;
    end if;
    if r.finished >= 3 and (p_config ->> 'bonus')::int > 0 then
      insert into public.league_credits (league_id, user_id, day_id, key, kind, amount, detail, created_at)
      values (p_day.league_id, r.user_id, p_day.id, 'dia:' || p_day.n || ':tres', 'participacion', (p_config ->> 'bonus')::int, jsonb_build_object('day', p_day.n), p_at)
      on conflict do nothing;
    end if;
    update public.league_entries set pos = r.pos, points = pts, best_ms = r.best_ms,
           credits = prize + case when r.finished >= 3 then (p_config ->> 'bonus')::int else 0 end
     where day_id = p_day.id and user_id = r.user_id;
  end loop;
  update public.league_days set status = 'cerrada', closed_at = p_at, closed_by = p_how where id = p_day.id;
end $$;

create function app.day_done(p_day uuid, p_user uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select count(*) filter (where status <> 'anulado') >= 3 and count(*) filter (where status = 'en_curso') = 0
    from public.league_attempts where day_id = p_day and user_id = p_user $$;

-- Pone la liga al día. Bloquea su fila: quien la llame va solo hasta que termine su operación.
create function app.league_tick(p_league uuid) returns public.leagues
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
      exit;
    end if;
    perform app.close_day(d, l.config, 'horario', d.closes_at);
  end loop;
  return l;
end $$;

----------------------------------------------------------------------- Operaciones
create function public.create_league(p_group uuid, p_name text, p_days int, p_starts_on date, p_config jsonb default '{}') returns uuid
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
         case when s.dice < 0.6 then 'dia' when s.dice < 0.85 then 'tarde' else 'noche' end,
         app.midnight(p_starts_on + (s.n - 1)), app.midnight(p_starts_on + s.n)
    from (select id, random() as dice, (row_number() over (order by random()))::int as n from public.sprints) s
   where s.n <= p_days;
  return new_id;
end $$;

create function public.join_league(p_league uuid, p_cars text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.leagues;
begin
  if not coalesce(app.is_member(app.league_group(p_league)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  l := app.league_tick(p_league);
  if l.status <> 'activa' then raise exception 'liga_cerrada'; end if;
  if exists (select 1 from public.league_players where league_id = l.id and user_id = auth.uid()) then raise exception 'ya_inscrito'; end if;
  if cardinality(p_cars) is distinct from (l.config ->> 'garage')::int or (select count(distinct c.id) from public.cars c where c.id = any (p_cars)) <> cardinality(p_cars) then
    raise exception 'garaje_no_valido';
  end if;
  insert into public.league_players (league_id, user_id) values (l.id, auth.uid());
  insert into public.league_cars (league_id, user_id, car_id) select l.id, auth.uid(), c from unnest(p_cars) c;
  insert into public.league_entries (day_id, user_id) select id, auth.uid() from public.league_days where league_id = l.id and status = 'abierta';
end $$;

create function app.my_league(p_league uuid) returns public.leagues
language plpgsql security definer set search_path = '' as $$
declare l public.leagues;
begin
  if not coalesce(app.is_member(app.league_group(p_league)), false)
     or not exists (select 1 from public.league_players where league_id = p_league and user_id = auth.uid()) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  l := app.league_tick(p_league);
  if l.status <> 'activa' then raise exception 'liga_cerrada'; end if;
  return l;
end $$;

-- El primer intento fija el coche y su estado para los tres.
create function public.league_start(p_day uuid, p_car text, p_tyre text default 'asfalto') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.leagues; d public.league_days; e public.league_entries; c public.league_cars; a public.league_attempts; t timestamptz;
begin
  l := app.my_league(app.day_league(p_day));
  t := app.clock();
  select * into d from public.league_days where id = p_day;
  if d.status <> 'abierta' or t >= d.closes_at then raise exception 'jornada_cerrada'; end if;
  select * into e from public.league_entries where day_id = d.id and user_id = auth.uid();
  if not found then raise exception 'no_participa'; end if;
  if exists (select 1 from public.league_attempts where day_id = d.id and user_id = auth.uid() and status = 'en_curso') then
    raise exception 'intento_abierto';
  end if;
  if (select count(*) from public.league_attempts where day_id = d.id and user_id = auth.uid() and status <> 'anulado') >= 3 then raise exception 'sin_intentos'; end if;
  if e.car_id is null then
    select * into c from public.league_cars where league_id = l.id and user_id = auth.uid() and car_id = p_car;
    if not found then raise exception 'garaje_no_valido'; end if;
    if c.repair_until is not null then raise exception 'coche_en_taller'; end if;
    if app.broken(l.config, c.wear) then raise exception 'coche_no_apto'; end if;
    update public.league_entries set car_id = c.car_id, wear_start = c.wear, levels = c.levels
     where day_id = d.id and user_id = auth.uid() returning * into e;
  elsif e.car_id <> p_car then raise exception 'coche_bloqueado';
  end if;
  insert into public.league_attempts (day_id, user_id, n, car_id, tyre, wear_start, started_at)
  values (d.id, auth.uid(), 1 + (select coalesce(max(n), 0) from public.league_attempts where day_id = d.id and user_id = auth.uid()), e.car_id, p_tyre, e.wear_start, t)
  returning * into a;
  return jsonb_build_object('id', a.id, 'sprint_id', d.sprint_id, 'condition', d.condition, 'hour', d.hour, 'car_id', a.car_id,
                            'wear', a.wear_start, 'levels', e.levels, 'damage', l.config ->> 'damage', 'retire', l.config ->> 'retire');
end $$;

-- Un intento a medias espera su tiempo hasta el cierre (puede estar sin cobertura). Solo su piloto lo da antes por perdido.
create function public.league_drop(p_day uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.leagues;
begin
  l := app.my_league(app.day_league(p_day));
  update public.league_attempts set status = 'no_terminado' where day_id = p_day and user_id = auth.uid() and status = 'en_curso';
  perform app.league_tick(l.id);
end $$;

create function public.league_submit(p_id uuid, p_drive_ms int, p_penalty_ms int, p_splits_ms int[], p_flags text[] default '{}', p_wear jsonb default null) returns text
language plpgsql security definer set search_path = '' as $$
declare a public.league_attempts; d public.league_days; l public.leagues; sp public.sprints; vmax numeric; t timestamptz; elapsed numeric;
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
  if elapsed > p_drive_ms + 15 * 60000 then v_flags := v_flags || 'envio_tardio'::text; end if;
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

-- El coche se quedó en el tramo: gasta el intento, sin tiempo. Reenviarlo tras un corte no cambia nada.
create function public.league_retire(p_id uuid, p_splits_ms int[], p_cause text, p_wear jsonb default null) returns text
language plpgsql security definer set search_path = '' as $$
declare a public.league_attempts; l public.leagues;
begin
  select * into a from public.league_attempts where id = p_id and user_id = auth.uid();
  if not found or not coalesce(app.is_member(app.league_group(app.day_league(a.day_id))), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  l := app.league_tick(app.day_league(a.day_id));
  select * into a from public.league_attempts where id = p_id;
  if a.status = 'abandono' then return a.status; end if;
  if a.status = 'no_terminado' then raise exception 'fuera_de_plazo'; end if;
  if a.status <> 'en_curso' then raise exception 'intento_ya_enviado'; end if;
  if app.retire_limit(l.config) is null then raise exception 'estado_no_valido'; end if;
  update public.league_attempts set status = 'abandono', splits_ms = p_splits_ms[1:3], submitted_at = app.clock(),
         cause = case when p_cause = any (app.parts()) then p_cause else 'accidente' end, wear_end = (select m.wear from app.merge_wear(a.wear_start, p_wear) m)
   where id = p_id;
  perform app.league_tick(l.id);
  return 'abandono';
end $$;

create function app.free_car(l public.leagues, p_car text) returns public.league_cars
language plpgsql security definer set search_path = '' as $$
declare c public.league_cars;
begin
  select * into c from public.league_cars where league_id = l.id and user_id = auth.uid() and car_id = p_car for update;
  if not found then raise exception 'garaje_no_valido'; end if;
  if c.repair_until is not null then raise exception 'coche_en_taller'; end if;
  -- Los tres intentos salen con el mismo coche en el mismo estado: hasta acabarlos no se toca.
  if exists (select 1 from public.league_entries e join public.league_days d on d.id = e.day_id
              where d.league_id = l.id and d.status = 'abierta' and e.user_id = auth.uid() and e.car_id = p_car and not e.settled) then
    raise exception 'coche_en_jornada';
  end if;
  return c;
end $$;

create function public.league_repair(p_league uuid, p_car text, p_parts text[]) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare l public.leagues; c public.league_cars; parts text[]; mins int; t timestamptz;
begin
  l := app.my_league(p_league);
  c := app.free_car(l, p_car);
  select array_agg(p order by array_position(app.parts(), p)), max(app.repair_minutes(l.config, (c.wear ->> p)::int)) into parts, mins
    from (select distinct unnest(p_parts) as p) x where p = any (app.parts()) and (c.wear ->> p)::int > 0;
  if parts is null then raise exception 'nada_que_reparar'; end if;
  t := app.clock();
  -- Los trabajos van en paralelo: manda el más largo.
  update public.league_cars set repair_parts = parts, repair_from = t, repair_until = t + make_interval(mins => mins)
   where league_id = l.id and user_id = auth.uid() and car_id = p_car;
  insert into public.league_log (league_id, user_id, car_id, kind, detail, created_at)
  values (l.id, auth.uid(), p_car, 'taller', jsonb_build_object('parts', to_jsonb(parts), 'minutes', mins), t);
  return t + make_interval(mins => mins);
end $$;

create function public.league_upgrade(p_league uuid, p_car text, p_item text) returns int
language plpgsql security definer set search_path = '' as $$
declare l public.leagues; c public.league_cars; lvl int; cost int; today int; has_turbo boolean;
begin
  l := app.my_league(p_league);
  c := app.free_car(l, p_car);
  select turbo into has_turbo from public.cars where id = p_car;
  if p_item is null or not (p_item in ('motor', 'transmision', 'suspension', 'frenos', 'direccion', 'neumaticos', 'aerodinamica')
      or (p_item = 'turbo' and has_turbo) or (p_item = 'admision' and not has_turbo)) then raise exception 'mejora_no_compatible'; end if;
  lvl := coalesce((c.levels ->> p_item)::int, 0) + 1;
  if lvl > 3 then raise exception 'nivel_maximo'; end if;
  select coalesce(max(n), 1) into today from public.league_days where league_id = l.id and status <> 'pendiente';
  if app.level_sum(c.levels) >= app.level_cap(l.config, today) then raise exception 'limite_de_mejoras'; end if;
  cost := (l.config -> 'costs' ->> (lvl - 1))::int;
  if app.balance(l.id, auth.uid()) < cost then raise exception 'sin_creditos'; end if;
  if cost > 0 then
    insert into public.league_credits (league_id, user_id, key, kind, amount, detail, created_at)
    values (l.id, auth.uid(), 'mejora:' || p_car || ':' || p_item || ':' || lvl, 'mejora', -cost, jsonb_build_object('car', p_car, 'item', p_item, 'level', lvl), app.clock());
  end if;
  update public.league_cars set levels = levels || jsonb_build_object(p_item, lvl) where league_id = l.id and user_id = auth.uid() and car_id = p_car;
  insert into public.league_log (league_id, user_id, car_id, kind, detail, created_at)
  values (l.id, auth.uid(), p_car, 'mejora', jsonb_build_object('item', p_item, 'level', lvl, 'cost', cost), app.clock());
  return lvl;
end $$;

-- Detalles que solo se ven: nunca cambian los tiempos.
create function public.league_extra(p_league uuid, p_item text) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.leagues; cost int;
begin
  l := app.my_league(p_league);
  cost := case p_item when 'faldillas' then 50 when 'faros' then 75 when 'dorsal' then 100 end;
  if cost is null then raise exception 'estado_no_valido'; end if;
  if exists (select 1 from public.league_players where league_id = l.id and user_id = auth.uid() and p_item = any (extras)) then raise exception 'nivel_maximo'; end if;
  if app.balance(l.id, auth.uid()) < cost then raise exception 'sin_creditos'; end if;
  insert into public.league_credits (league_id, user_id, key, kind, amount, detail, created_at)
  values (l.id, auth.uid(), 'estetica:' || p_item, 'estetica', -cost, jsonb_build_object('item', p_item), app.clock());
  update public.league_players set extras = extras || p_item where league_id = l.id and user_id = auth.uid();
end $$;

-- Un voto por persona y jornada; se puede cambiar mientras siga abierta. Con el último SÍ se avanza en la misma operación.
create function public.league_vote(p_day uuid, p_yes boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare l public.leagues; d public.league_days; nxt public.league_days; total int; t timestamptz;
begin
  if p_yes is null then raise exception 'estado_no_valido'; end if;
  l := app.my_league(app.day_league(p_day));
  t := app.clock();
  select * into d from public.league_days where id = p_day;
  if d.status <> 'abierta' or t >= d.closes_at then raise exception 'jornada_cerrada'; end if;
  if not exists (select 1 from public.league_entries where day_id = d.id and user_id = auth.uid()) then raise exception 'no_participa'; end if;
  select count(*) into total from public.league_entries where day_id = d.id;
  if exists (select 1 from public.league_entries where day_id = d.id and not app.day_done(d.id, user_id)) then raise exception 'faltan_intentos'; end if;
  insert into public.league_votes (day_id, user_id, yes, voted_at) values (d.id, auth.uid(), p_yes, t)
  on conflict (day_id, user_id) do update set yes = excluded.yes, voted_at = excluded.voted_at;
  if (select count(*) from public.league_votes v join public.league_entries e on e.day_id = v.day_id and e.user_id = v.user_id where v.day_id = d.id and v.yes) < total then return false; end if;
  perform app.close_day(d, l.config, 'votacion', t);
  -- La siguiente se abre ya, pero cierra en su propia fecha: adelantar nunca acorta un día ni se salta ninguno.
  select * into nxt from public.league_days where league_id = l.id and status = 'pendiente' order by n limit 1;
  if found then perform app.open_day(nxt, t); else perform app.league_tick(l.id); end if;
  return true;
end $$;

-- Quien administra marca inactivos; vale desde la próxima jornada, así que no puede fabricar una unanimidad.
create function public.league_set_active(p_league uuid, p_user uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(app.is_admin(app.league_group(p_league)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  perform app.league_tick(p_league);
  update public.league_players set active = coalesce(p_active, active) where league_id = p_league and user_id = p_user;
end $$;

create function public.cancel_league(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare l public.leagues;
begin
  if not coalesce(app.is_admin(app.league_group(p_league)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  l := app.league_tick(p_league);
  if l.status <> 'activa' then raise exception 'liga_cerrada'; end if;
  update public.leagues set status = 'cancelada', finished_at = app.clock() where id = l.id;
end $$;

-- Solo con la jornada abierta: una vez repartidos los premios ya no se tocan.
create function public.review_league_attempt(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.league_attempts; d public.league_days; e public.league_entries; l public.leagues;
begin
  select * into a from public.league_attempts where id = p_id;
  if not found or not coalesce(app.is_admin(app.league_group(app.day_league(a.day_id))), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  l := app.league_tick(app.day_league(a.day_id));
  select * into a from public.league_attempts where id = p_id;
  select * into d from public.league_days where id = a.day_id;
  if d.status <> 'abierta' or l.status <> 'activa' then raise exception 'jornada_cerrada'; end if;
  if p_status is null or p_status not in ('valido', 'no_valido', 'anulado') or a.status = 'en_curso' or (p_status = 'valido' and a.drive_ms is null) then raise exception 'estado_no_valido'; end if;
  update public.league_attempts set status = p_status where id = p_id;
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

----------------------------------------------------------------------- Consultas
create function app.league_standings(p_league uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  with agg as (
    select p.user_id, max(pr.display_name) as name, bool_and(p.active) as active, coalesce(sum(e.points), 0)::int as points,
           count(*) filter (where e.pos = 1)::int as wins, count(*) filter (where e.pos <= 3)::int as podiums, count(e.best_ms)::int as days, coalesce(sum(e.best_ms), 0)::bigint as total_ms
      from public.league_players p join public.profiles pr on pr.id = p.user_id
      left join public.league_days d on d.league_id = p.league_id and d.status = 'cerrada'
      left join public.league_entries e on e.day_id = d.id and e.user_id = p.user_id
     where p.league_id = p_league group by p.user_id
  ), o as (select a.*, rank() over (order by points desc, wins desc, days desc, total_ms)::int as pos from agg a)
  select coalesce(jsonb_agg(to_jsonb(o) order by pos, name), '[]') from o $$;

create function public.league_state(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.leagues; d public.league_days; me uuid := auth.uid(); today int;
begin
  if not coalesce(app.is_member(app.league_group(p_league)), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  l := app.league_tick(p_league);
  select * into d from public.league_days where league_id = l.id and status = 'abierta';
  select coalesce(max(n), 1) into today from public.league_days where league_id = l.id and status <> 'pendiente';
  return jsonb_build_object(
    'now', app.clock(),
    'league', to_jsonb(l),
    'admin', app.is_admin(l.group_id),
    'joined', exists (select 1 from public.league_players where league_id = l.id and user_id = me),
    'credits', app.balance(l.id, me),
    'level_cap', app.level_cap(l.config, today),
    'extras', coalesce((select to_jsonb(extras) from public.league_players where league_id = l.id and user_id = me), '[]'),
    'days', (select jsonb_agg(to_jsonb(x) - 'league_id' order by x.n) from public.league_days x where x.league_id = l.id),
    'today', case when d.id is not null then jsonb_build_object('day_id', d.id, 'players', (
      select coalesce(jsonb_agg(jsonb_build_object('user_id', e.user_id, 'name', pr.display_name, 'car_id', e.car_id, 'settled', e.settled,
               'used', (select count(*) from public.league_attempts a where a.day_id = d.id and a.user_id = e.user_id and a.status <> 'anulado'),
               'done', app.day_done(d.id, e.user_id), 'vote', v.yes) order by pr.display_name), '[]')
        from public.league_entries e join public.profiles pr on pr.id = e.user_id left join public.league_votes v on v.day_id = e.day_id and v.user_id = e.user_id
       where e.day_id = d.id)) end,
    'standings', app.league_standings(l.id),
    'cars', coalesce((select jsonb_agg((to_jsonb(c) - 'league_id' - 'user_id') || jsonb_build_object('minutes',
               (select jsonb_object_agg(p, case when (c.wear ->> p)::int > 0 then app.repair_minutes(l.config, (c.wear ->> p)::int) else 0 end) from unnest(app.parts()) p)) order by c.car_id)
               from public.league_cars c where c.league_id = l.id and c.user_id = me), '[]'),
    'ledger', coalesce((select jsonb_agg(to_jsonb(k) - 'league_id' - 'user_id' - 'key' order by k.id desc) from (select * from public.league_credits where league_id = l.id and user_id = me order by id desc limit 100) k), '[]'),
    'log', coalesce((select jsonb_agg(to_jsonb(k) - 'league_id' - 'user_id' order by k.id desc) from (select * from public.league_log where league_id = l.id and user_id = me order by id desc limit 60) k), '[]'));
end $$;

create function public.league_day(p_day uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(app.is_member(app.league_group(app.day_league(p_day))), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return jsonb_build_object(
    'ranking', (select coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('name', pr.display_name, 'points', e.points, 'credits', e.credits) order by r.pos, pr.display_name), '[]')
                  from app.day_ranking(p_day) r join public.profiles pr on pr.id = r.user_id left join public.league_entries e on e.day_id = p_day and e.user_id = r.user_id),
    'attempts', (select coalesce(jsonb_agg(to_jsonb(a) - 'day_id' - 'wear_start' - 'wear_end' || jsonb_build_object('name', pr.display_name) order by a.user_id, a.n), '[]')
                   from public.league_attempts a join public.profiles pr on pr.id = a.user_id where a.day_id = p_day));
end $$;

----------------------------------------------------------------------- Permisos
revoke execute on all functions in schema app from public, anon;
revoke execute on function app.league_defaults(), app.is_int(jsonb, int, int), app.league_config(jsonb), app.repair_minutes(jsonb, int), app.retire_limit(jsonb), app.broken(jsonb, jsonb), app.level_cap(jsonb, int), app.level_sum(jsonb),
  app.balance(uuid, uuid), app.day_ranking(uuid), app.settle(public.league_days, uuid, timestamptz), app.open_day(public.league_days, timestamptz),
  app.close_day(public.league_days, jsonb, text, timestamptz), app.day_done(uuid, uuid), app.league_tick(uuid), app.my_league(uuid), app.free_car(public.leagues, text),
  app.league_standings(uuid), app.clock(), app.midnight(date) from authenticated;
grant execute on function app.league_group(uuid), app.day_league(uuid) to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on function public.create_league(uuid, text, int, date, jsonb), public.join_league(uuid, text[]), public.league_start(uuid, text, text), public.league_drop(uuid),
  public.league_submit(uuid, int, int, int[], text[], jsonb), public.league_retire(uuid, int[], text, jsonb), public.league_repair(uuid, text, text[]), public.league_upgrade(uuid, text, text), public.league_extra(uuid, text),
  public.league_vote(uuid, boolean), public.league_set_active(uuid, uuid, boolean), public.cancel_league(uuid), public.review_league_attempt(uuid, text),
  public.league_state(uuid), public.league_day(uuid) to authenticated;
