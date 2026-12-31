-- Panel de la persona dueña del juego: quién lo ve, qué cuenta y quién puede escribir en él.
\pset tuples_only on
\pset format unaligned
insert into auth.users (id, raw_user_meta_data) select test.uid(n), jsonb_build_object('display_name', 'Panel ' || n) from generate_series(601, 604) n;
insert into public.app_admins values (test.uid(601));
insert into app.founder_codes values (app.hash('segundo-fundador'), now() + interval '1 day');
create function test.panel(n int) returns jsonb language sql as
$$ select x from jsonb_array_elements(public.admin_overview() -> 'players') x where x ->> 'id' = test.uid(n)::text $$;

set role anon;
select test.denied('select public.admin_overview()', 'permission denied', 'sin sesión no se ve el panel');
select test.denied($$select public.ping('menu')$$, 'permission denied', 'ni se avisa de nada');
set role authenticated;
select test.login(602);
select test.denied('select public.admin_overview()', 'sin_permiso', 'un jugador no ve quién juega');
select test.denied('select * from app.presence', 'permission denied', 'ni leyendo la tabla');
select test.denied('select * from app.play_days', 'permission denied', 'ni el tiempo jugado de nadie');
select test.denied(format('insert into public.app_admins values (%L)', test.uid(602)), 'permission denied|row-level security', 'ni se nombra a sí mismo');
select test.denied($$select public.ping('hackeando')$$, 'estado_no_valido', 'solo valen los estados conocidos');

select test.at('2027-06-01 23:59:00+01');
select public.ping('menu') \g /dev/null
select test.pass(interval '30 seconds');
select public.ping('carrera', 'valleseco-artenara', '<b>no</b>', true) \g /dev/null
select public.ping('carrera', 'valleseco-artenara', 'peugiot-208-r4', true) \g /dev/null
select test.pass(interval '60 seconds');
select public.ping('carrera', 'valleseco-artenara', 'peugiot-208-r4') \g /dev/null
select test.login(601);
select test.ok((test.panel(602) ->> 'online')::boolean and test.panel(602) ->> 'stage_id' = 'valleseco-artenara', 'quien es dueño ve quién corre y dónde');
select test.ok((test.panel(602) ->> 'runs_week')::int = 1, 'dos avisos seguidos de salida cuentan una carrera');
select test.ok((test.panel(602) ->> 'seconds_week')::int between 89 and 92 and (test.panel(602) ->> 'seconds_today')::int between 59 and 61, 'el tiempo lo cuenta el servidor, por días de Canarias');
select test.ok(test.panel(603) ->> 'seen_at' is null and not (test.panel(603) ->> 'online')::boolean, 'quien nunca ha avisado sale sin datos');
select test.pass(interval '10 minutes');
select test.ok(not (test.panel(602) ->> 'online')::boolean, 'a los pocos minutos deja de salir conectado');
select test.login(602);
select public.ping('menu') \g /dev/null
select test.login(601);
select test.ok((test.panel(602) ->> 'seconds_week')::int < 95, 'y el rato fuera no se cuenta como jugado');
select test.ok(jsonb_array_length(public.admin_overview() -> 'results') = 40 and jsonb_array_length(public.admin_overview() -> 'rooms') > 0, 'con las últimas carreras y las salas');
select test.ok(position('code_hash' in public.admin_overview()::text) = 0, 'sin códigos de invitación');

-- Código de dueño en una cuenta que ya existía.
select test.login(603);
select test.ok(public.redeem_invitation('segundo-fundador') is null, 'el código de dueño vale para una cuenta que ya existía');
select test.ok(public.can_create_group(), 'y le abre el panel');
select test.login(604);
select test.denied($$select public.redeem_invitation('segundo-fundador')$$, 'invitacion_no_valida', 'una sola vez');
select test.ok(not public.can_create_group(), 'y quien lo repite no gana nada');
reset role;
