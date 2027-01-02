-- Rally Canarias · volver a simular los mejores tiempos, altas por origen y sondeo barato.

----------------------------------------------------------------------- Grabación de los mandos
-- Con ella cualquiera de la liga puede repetir la carrera en su dispositivo y ver si sale el mismo tiempo.
-- El servidor no la interpreta ni decide nada: solo la guarda junto al recorrido, y dura lo mismo.
alter table public.league_replays add column tape text check (octet_length(tape) <= 200000);

-- Da igual que alguien la cambie después: una grabación solo cuadra si conduciendo así sale de verdad ese tiempo.
create function public.save_league_tape(p_attempt uuid, p_tape text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.league_attempts a where a.id = p_attempt and a.user_id = auth.uid()
                  and coalesce(app.is_member(app.league_group(app.day_league(a.day_id))), false)) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if p_tape is null or p_tape !~ '^[0-9A-Za-z,:+/=-]+$' or octet_length(p_tape) > 200000 then raise exception 'repeticion_no_valida'; end if;
  update public.league_replays set tape = p_tape where attempt_id = p_attempt;
  return found;
end $$;

-- Los cinco primeros y los tiempos en duda, con todo lo que hace falta para repetirlos. Las condiciones salen del servidor, no de quien corrió.
create function public.league_tapes(p_day uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare l public.leagues; d public.league_days;
begin
  if not coalesce(app.is_member(app.league_group(app.day_league(p_day))), false) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  l := app.league_tick(app.day_league(p_day));
  select * into d from public.league_days where id = p_day;
  if d.status = 'pendiente' or (d.status = 'abierta' and not app.day_done(p_day, auth.uid())) then raise exception 'quedan_intentos'; end if;
  return jsonb_build_object(
    'sprint_id', d.sprint_id, 'condition', d.condition, 'damage', l.config ->> 'damage', 'retire', l.config ->> 'retire',
    'runs', (
      with best as (
        select distinct on (a.user_id, a.status) a.* from public.league_attempts a
         where a.day_id = p_day and a.status in ('valido', 'revision') and a.total_ms is not null and a.submitted_at > app.clock() - interval '29 days'
         order by a.user_id, a.status, a.total_ms, a.n),
      chosen as (
        (select * from best where status = 'valido' order by total_ms, submitted_at limit 5) union all (select * from best where status = 'revision' order by total_ms limit 20))
      select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'user_id', c.user_id, 'name', pr.display_name, 'car_id', c.car_id, 'tyre', c.tyre, 'wear', c.wear_start, 'levels', e.levels,
               'total_ms', c.total_ms, 'penalty_ms', c.penalty_ms, 'review', c.status = 'revision', 'tape', r.tape) order by c.total_ms), '[]')
        from chosen c join public.profiles pr on pr.id = c.user_id join public.league_entries e on e.day_id = c.day_id and e.user_id = c.user_id
        left join public.league_replays r on r.attempt_id = c.id));
end $$;

----------------------------------------------------------------------- Sondeo
-- Resumen de todo lo que enseña la pantalla de la liga: mientras no cambie, no hace falta descargar nada más.
create function public.league_mark(p_league uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare state jsonb := public.league_state(p_league); today uuid := (state -> 'today' ->> 'day_id')::uuid;
begin
  return md5(concat((state - 'now')::text, case when today is not null then public.league_day(today) end::text, public.league_pending(p_league)::text, public.league_goals(p_league)::text));
end $$;

----------------------------------------------------------------------- Altas sin invitación
-- El tope era uno solo para todo el juego: una persona podía gastarlo y dejar a las demás sin crear ligas ese día.
-- Del origen solo se guarda un resumen con una sal que cambia cada día y no sale de aquí: no se puede volver a la dirección.
create table app.signup_origins (
  on_date date not null,
  origin text not null,
  n int not null default 0,
  primary key (on_date, origin)
);
alter table app.signup_origins enable row level security;
alter table app.open_signups add column salt text not null default gen_random_uuid()::text;

create function public.open_signup(p_origin text) returns void
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'utc')::date; v_salt text; v_origin text;
begin
  insert into app.open_signups as s (on_date, n) values (today, 0) on conflict (on_date) do update set n = s.n returning salt into v_salt;
  v_origin := encode(sha256(convert_to(v_salt || coalesce(nullif(btrim(p_origin), ''), 'desconocido'), 'UTF8')), 'hex');
  insert into app.signup_origins as s (on_date, origin, n) values (today, v_origin, 1)
  on conflict (on_date, origin) do update set n = s.n + 1 where s.n < 10;
  if not found then raise exception 'demasiadas_altas'; end if;
  -- El tope general sigue existiendo, más alto: protege la cuota gratuita si alguien cambia de dirección sin parar.
  update app.open_signups set n = n + 1 where on_date = today and n < 200;
  if not found then raise exception 'demasiadas_altas'; end if;
  delete from app.open_signups where on_date < today - 7;
  delete from app.signup_origins where on_date < today;
end $$;

----------------------------------------------------------------------- Permisos
revoke all on app.signup_origins from public, anon, authenticated;
revoke execute on function public.save_league_tape(uuid, text), public.league_tapes(uuid), public.league_mark(uuid), public.open_signup(text) from public, anon, authenticated;
grant execute on function public.save_league_tape(uuid, text), public.league_tapes(uuid), public.league_mark(uuid) to authenticated;
grant execute on function public.open_signup(text) to service_role;
