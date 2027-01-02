-- Avisos en el móvil: cuando todos los participantes de una jornada han gastado sus intentos, lo sabe toda la liga.
-- El aviso se apunta aquí en la misma operación que gasta el último intento, y la función «avisos» lo reparte.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create schema if not exists extensions;
    create extension if not exists pg_net with schema extensions;
  end if;
end $$;

-- Las claves del servicio de avisos las crea la propia función la primera vez. Solo ella puede leerlas.
create table app.push_config (
  only_one boolean primary key default true check (only_one),
  public_key text not null,
  private_key jsonb not null,
  url text not null check (url ~ '^https?://')
);

-- Un dispositivo que quiere avisos. Solo se admiten los servicios de los navegadores: el servidor llamará a esa dirección.
create table app.push_devices (
  endpoint text primary key check (length(endpoint) <= 1000 and endpoint ~ '^https://([a-z0-9-]+\.googleapis\.com|[a-z0-9-]+\.google\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|[a-z0-9.-]+\.push\.apple\.com)/'),
  user_id uuid not null references public.profiles (id) on delete cascade,
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  created_at timestamptz not null default now()
);
create index push_devices_user on app.push_devices (user_id);

-- Un aviso por jornada, y nunca dos.
create table app.day_notices (
  day_id uuid primary key references public.league_days (id) on delete cascade,
  created_at timestamptz not null,
  claimed_at timestamptz,
  tries int not null default 0,
  sent_at timestamptz
);

alter table app.push_config enable row level security;
alter table app.push_devices enable row level security;
alter table app.day_notices enable row level security;
revoke all on app.push_config, app.push_devices, app.day_notices from public, anon, authenticated;

-- ¿Han acabado todos? Si es así, apunta el aviso y despierta a la función. Un fallo aquí jamás impide guardar un tiempo.
create function app.day_notice(p_day uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.league_days; n int; pending int; target text;
begin
  select * into d from public.league_days where id = p_day and status = 'abierta';
  if not found or exists (select 1 from app.day_notices where day_id = p_day) then return; end if;
  -- Quien ya no está en la sala no hace esperar a nadie; y corriendo a solas no hay a quién avisar.
  select count(*), count(*) filter (where not app.day_done(p_day, e.user_id)) into n, pending
    from public.league_entries e join public.leagues l on l.id = d.league_id
    join public.group_members m on m.group_id = l.group_id and m.user_id = e.user_id
   where e.day_id = p_day and l.status = 'activa';
  if n < 2 or pending > 0 then return; end if;
  insert into app.day_notices (day_id, created_at) values (p_day, app.clock()) on conflict do nothing;
  if not found then return; end if;
  select url into target from app.push_config;
  if target is not null and to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    execute 'select net.http_post(url := $1, body := ''{"action":"repartir"}''::jsonb, timeout_milliseconds := 15000)' using target;
  end if;
exception when others then
  raise warning 'aviso de jornada: %', sqlerrm;
end $$;

create function app.attempt_notice() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status <> 'en_curso' and new.status is distinct from old.status then perform app.day_notice(new.day_id); end if;
  return null;
end $$;
create trigger attempt_notice after update of status on public.league_attempts for each row execute function app.attempt_notice();

create function app.member_notice() returns trigger language plpgsql security definer set search_path = '' as $$
declare d uuid;
begin
  for d in select x.id from public.league_days x join public.leagues l on l.id = x.league_id where l.group_id = old.group_id and x.status = 'abierta' loop
    perform app.day_notice(d);
  end loop;
  return null;
end $$;
create trigger member_notice after delete on public.group_members for each row execute function app.member_notice();

----------------------------------------------------------------------- Lo que puede hacer cada persona: apuntar y borrar su dispositivo
create function public.push_on(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'sin_sesion' using errcode = '42501'; end if;
  -- Si en este dispositivo entra otra persona, los avisos pasan a ser suyos.
  insert into app.push_devices (endpoint, user_id, p256dh, auth) values (p_endpoint, me, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = me, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- Hasta cinco dispositivos por persona; se cae el más antiguo.
  delete from app.push_devices where user_id = me and endpoint <> p_endpoint and endpoint not in
    (select endpoint from app.push_devices where user_id = me and endpoint <> p_endpoint order by created_at desc limit 4);
exception when check_violation or not_null_violation then raise exception 'dispositivo_no_valido';
end $$;

create function public.push_off(p_endpoint text) returns void language sql security definer set search_path = '' as
$$ delete from app.push_devices where endpoint = p_endpoint and user_id = auth.uid() $$;

----------------------------------------------------------------------- Lo que solo puede hacer la función «avisos»
create function public.push_keys(p_public text default null, p_private jsonb default null, p_url text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_public is not null then
    insert into app.push_config (public_key, private_key, url) values (p_public, p_private, p_url) on conflict do nothing;
  end if;
  return (select jsonb_build_object('public', public_key, 'private', private_key) from app.push_config);
end $$;

-- Reserva los avisos por enviar: aunque se llame dos veces a la vez, cada uno sale una sola vez.
create function public.push_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t timestamptz := app.clock(); ids uuid[];
begin
  with next as (
    select day_id from app.day_notices
     where sent_at is null and tries < 5 and created_at > t - interval '12 hours' and (claimed_at is null or claimed_at < t - interval '2 minutes')
     for update skip locked
  ), taken as (update app.day_notices n set claimed_at = t, tries = tries + 1 from next where n.day_id = next.day_id returning n.day_id)
  select array_agg(day_id) into ids from taken;
  return coalesce((
    select jsonb_agg(jsonb_build_object('day_id', d.id, 'n', d.n, 'sprint_id', d.sprint_id, 'league', l.name,
             'devices', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)), '[]')
                           from public.league_entries e join public.group_members m on m.group_id = l.group_id and m.user_id = e.user_id
                           join app.push_devices p on p.user_id = e.user_id where e.day_id = d.id)))
      from public.league_days d join public.leagues l on l.id = d.league_id where d.id = any (ids)), '[]');
end $$;

create function public.push_done(p_day uuid, p_gone text[] default '{}') returns void
language plpgsql security definer set search_path = '' as $$
begin
  update app.day_notices set sent_at = app.clock() where day_id = p_day;
  delete from app.push_devices where endpoint = any (p_gone);
end $$;

revoke execute on function app.day_notice(uuid), app.attempt_notice(), app.member_notice(), public.push_on(text, text, text), public.push_off(text),
  public.push_keys(text, jsonb, text), public.push_claim(), public.push_done(uuid, text[]) from public, anon, authenticated;
grant execute on function public.push_on(text, text, text), public.push_off(text) to authenticated;
grant execute on function public.push_keys(text, jsonb, text), public.push_claim(), public.push_done(uuid, text[]) to service_role;
