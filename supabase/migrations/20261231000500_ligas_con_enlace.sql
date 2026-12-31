-- Rally Canarias · ligas sin correo ni contraseña: se crea con un nombre, se invita con un enlace.
-- La cuenta es la sesión guardada en el dispositivo; para usarla en otro (o recuperarla) hay enlaces de entrada.

-- Crear una liga ya no pide código, así que las altas sin invitación tienen un tope diario para todo el juego.
create table app.open_signups (
  on_date date primary key,
  n int not null default 0
);
alter table app.open_signups enable row level security;

create function public.open_signup() returns void
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'utc')::date;
begin
  insert into app.open_signups as s (on_date, n) values (today, 1)
  on conflict (on_date) do update set n = s.n + 1 where s.n < 60;
  if not found then raise exception 'demasiadas_altas'; end if;
  delete from app.open_signups where on_date < today - 7;
end $$;

-- Qué hay detrás de un enlace, para enseñarlo antes de entrar. Nulo si no vale.
create function public.signup_preview(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when not public.signup_code_ok(p_code) then null
    else coalesce((
      select jsonb_build_object('name', coalesce(l.name, g.name), 'host', p.display_name, 'league', l.id is not null, 'days', l.days, 'starts_on', l.starts_on,
                                'players', (select count(*) from public.group_members m where m.group_id = g.id))
        from public.invitations i join public.private_groups g on g.id = i.group_id join public.profiles p on p.id = i.created_by
        left join lateral (select x.id, x.name, x.starts_on, (select count(*) from public.league_days d where d.league_id = x.id) as days
                             from public.leagues x where x.group_id = g.id and x.status = 'activa' order by x.created_at desc limit 1) l on true
       where i.code_hash = app.hash(p_code)), '{}') end $$;

-- Liga para gente nueva: crea también su sala, con quien la crea como administrador.
create function public.new_league(p_name text, p_days int, p_starts_on date, p_config jsonb default '{}') returns uuid
language plpgsql security definer set search_path = '' as $$
declare g uuid; me uuid := auth.uid();
begin
  if me is null then raise exception 'sin_sesion' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('liga' || me::text, 0));
  if (select count(*) from public.leagues l where l.created_by = me and l.status = 'activa'
        and exists (select 1 from public.league_days d where d.league_id = l.id and d.closes_at > app.clock())) >= 5 then
    raise exception 'demasiadas_ligas';
  end if;
  insert into public.private_groups (name, created_by) values (left(btrim(p_name), 40), me) returning id into g;
  insert into public.group_members (group_id, user_id, role) values (g, me, 'admin');
  return public.create_league(g, p_name, p_days, p_starts_on, p_config);
end $$;

-- Enlace para entrar con una cuenta desde otro dispositivo. Un solo uso.
-- El propio vale 30 días. El de otra persona (perdió el móvil) vale 24 horas, solo lo da quien administra
-- todas las salas en las que está, y queda anunciado en la charla: nadie entra por otro a escondidas.
drop function public.create_recovery(uuid);
create function public.entry_link(p_user uuid default null) returns text
language plpgsql security definer set search_path = '' as $$
declare code text; me uuid := auth.uid(); u uuid := coalesce(p_user, auth.uid());
begin
  if me is null then raise exception 'sin_sesion' using errcode = '42501'; end if;
  if u <> me then
    if not coalesce(app.shares_group(u), false)
       or exists (select 1 from public.app_admins where user_id = u)
       or exists (select 1 from public.group_members m where m.user_id = u and not app.is_admin(m.group_id)) then
      raise exception 'sin_permiso' using errcode = '42501';
    end if;
    insert into public.comments (group_id, user_id, body)
    select m.group_id, me, 'He creado un enlace para que ' || p.display_name || ' vuelva a entrar desde otro dispositivo.'
      from public.group_members m join public.profiles p on p.id = m.user_id where m.user_id = u;
  end if;
  code := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  delete from app.recovery_codes where user_id = u and created_by = me;
  insert into app.recovery_codes (code_hash, user_id, created_by, expires_at)
  values (app.hash(code), u, me, now() + case when u = me then interval '30 days' else interval '24 hours' end);
  return code;
end $$;

----------------------------------------------------------------------- Permisos
revoke all on app.open_signups from public, anon, authenticated;
revoke execute on function public.open_signup(), public.signup_preview(text), public.new_league(text, int, date, jsonb), public.entry_link(uuid) from public, anon, authenticated;
grant execute on function public.open_signup(), public.signup_preview(text) to service_role;
grant execute on function public.new_league(text, int, date, jsonb), public.entry_link(uuid) to authenticated;
