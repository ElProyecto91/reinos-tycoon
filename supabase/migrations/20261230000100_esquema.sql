-- Rally Canarias · esquema. Pensado para Supabase (usa auth.users y auth.uid()).

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 1 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Quién puede crear grupos. Solo se rellena a mano desde el panel de Supabase.
create table public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.private_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 3 and 40),
  max_members int not null default 50 check (max_members between 2 and 50),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.private_groups (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'jugador' check (role in ('admin', 'jugador')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create index group_members_user_idx on public.group_members (user_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.private_groups (id) on delete cascade,
  -- Solo se guarda el resumen SHA-256: el código no se puede recuperar.
  code_hash text not null unique,
  created_by uuid not null references public.profiles (id),
  max_uses int not null check (max_uses between 1 and 50),
  uses int not null default 0 check (uses >= 0),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index invitations_group_idx on public.invitations (group_id);

create table public.cars (
  id text primary key,
  name text not null,
  category text not null,
  max_speed numeric not null check (max_speed > 0)
);

create table public.player_cars (
  user_id uuid not null references public.profiles (id) on delete cascade,
  car_id text not null references public.cars (id),
  look jsonb not null default '{}' check (octet_length(look::text) < 2000),
  updated_at timestamptz not null default now(),
  primary key (user_id, car_id)
);

create table public.stages (
  id text primary key,
  name text not null,
  length_m numeric not null check (length_m > 0),
  -- Número de parciales que debe tener un recorrido completo (incluida la meta).
  splits int not null check (splits > 0)
);

create table public.championships (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.private_groups (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 3 and 60),
  status text not null default 'borrador' check (status in ('borrador', 'publicado', 'finalizado')),
  points int[] not null default '{25,18,15,12,10,8,6,4,2,1}' check (cardinality(points) between 1 and 50 and 0 <= all (points)),
  created_by uuid not null default auth.uid() references public.profiles (id),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index championships_group_idx on public.championships (group_id);

create table public.championship_stages (
  id uuid primary key default gen_random_uuid(),
  championship_id uuid not null references public.championships (id) on delete cascade,
  stage_id text not null references public.stages (id),
  position int not null check (position > 0),
  condition text not null default 'seco' check (condition in ('seco', 'mojado')),
  max_attempts int not null default 1 check (max_attempts between 1 and 20),
  opens_at timestamptz not null default now(),
  closes_at timestamptz not null,
  unique (championship_id, position),
  check (closes_at > opens_at)
);

create table public.championship_entries (
  championship_id uuid not null references public.championships (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  car_id text not null references public.cars (id),
  joined_at timestamptz not null default now(),
  primary key (championship_id, user_id)
);

create table public.stage_attempts (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.private_groups (id) on delete cascade,
  championship_stage_id uuid references public.championship_stages (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  stage_id text not null references public.stages (id),
  car_id text not null references public.cars (id),
  condition text not null check (condition in ('seco', 'mojado')),
  tyre text not null check (tyre in ('asfalto', 'mixto', 'lluvia')),
  attempt_number int not null default 1 check (attempt_number > 0),
  status text not null default 'en_curso' check (status in ('en_curso', 'valido', 'revision', 'no_valido', 'anulado')),
  drive_ms int check (drive_ms > 0),
  penalty_ms int check (penalty_ms >= 0),
  total_ms int generated always as (drive_ms + penalty_ms) stored,
  splits_ms int[],
  flags text[] not null default '{}',
  review_note text check (char_length(review_note) <= 500),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  created_at timestamptz not null default now()
);
create index attempts_cs_idx on public.stage_attempts (championship_stage_id, user_id);
create index attempts_record_idx on public.stage_attempts (group_id, stage_id, total_ms);
create index attempts_user_idx on public.stage_attempts (user_id, created_at desc);

create table public.race_ghosts (
  attempt_id uuid primary key references public.stage_attempts (id) on delete cascade,
  data text not null check (octet_length(data) <= 400000),
  created_at timestamptz not null default now()
);

create table public.championship_results (
  championship_id uuid not null references public.championships (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  position int not null,
  points int not null,
  wins int not null,
  podiums int not null,
  stages_completed int not null,
  total_ms bigint not null,
  created_at timestamptz not null default now(),
  primary key (championship_id, user_id)
);

create table public.achievements (
  user_id uuid not null references public.profiles (id) on delete cascade,
  code text not null,
  championship_id uuid references public.championships (id) on delete cascade,
  earned_at timestamptz not null default now(),
  primary key (user_id, code)
);
