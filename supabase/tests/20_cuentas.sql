-- Altas por código, recuperación de contraseña y aviso de envío tardío.
\pset tuples_only on
\pset format unaligned
grant usage on schema test to service_role;
grant all on test.vars to service_role;
grant execute on all functions in schema test to service_role;

insert into auth.users (id, raw_user_meta_data) select test.uid(n), jsonb_build_object('display_name', 'Nuevo ' || n) from generate_series(301, 306) n;
insert into app.founder_codes values (app.hash('codigo-fundador'), now() + interval '1 day'), (app.hash('fundador-caducado'), now() - interval '1 day');

set role authenticated;
select test.login(301);
select test.denied($$select public.signup_code_ok('x')$$, 'permission denied', 'un jugador no sondea códigos');
select test.denied(format('select public.signup_claim(%L, %L)', 'codigo-fundador', test.uid(301)), 'permission denied', 'un jugador no se hace dueño');
select test.denied($$select public.recovery_claim('x')$$, 'permission denied', 'un jugador no canjea recuperaciones');
select test.denied(format('select app.redeem_for(%L, %L)', 'x', test.uid(301)), 'permission denied', 'ni usa el canje interno');
select test.denied('select * from app.founder_codes', 'permission denied', 'ni lee los códigos de dueño');
select test.denied('select * from app.recovery_codes', 'permission denied', 'ni los de recuperación');
set role anon;
select test.denied($$select public.signup_code_ok('x')$$, 'permission denied', 'sin sesión no se sondean códigos');
select test.denied('select public.can_create_group()', 'permission denied', 'sin sesión no se pregunta por permisos');

set role service_role;
select test.ok(public.signup_code_ok('codigo-fundador'), 'el código de dueño vale para el alta');
select test.ok(not public.signup_code_ok('fundador-caducado'), 'caducado, no');
select test.ok(not public.signup_code_ok('inventado'), 'inventado, tampoco');
select public.signup_claim('codigo-fundador', test.uid(301));
select test.ok(not public.signup_code_ok('codigo-fundador'), 'el código de dueño es de un solo uso');
select test.denied(format('select public.signup_claim(%L, %L)', 'codigo-fundador', test.uid(302)), 'invitacion_no_valida', 'y no se canjea dos veces');

set role authenticated;
select test.login(301);
select test.ok(public.can_create_group(), 'la persona dueña puede crear salas');
select test.put('g3', public.create_group('Sala de cuentas')::text);
select test.put('i3', public.create_invitation(test.get('g3')::uuid, 2, 1));
select test.login(302);
select test.ok(not public.can_create_group(), 'el resto no');

set role service_role;
select test.ok(public.signup_code_ok(test.get('i3')), 'la invitación vale para el alta');
select public.signup_claim(test.get('i3'), test.uid(302));
select public.signup_claim(test.get('i3'), test.uid(303));
select test.ok(not public.signup_code_ok(test.get('i3')), 'agotada, ya no');
set role authenticated;
select test.login(302);
select test.ok((select count(*) from public.group_members where group_id = test.get('g3')::uuid) = 3, 'el alta mete en la sala');

-- Recuperación: solo la persona dueña, y nunca sobre cuentas ajenas a sus salas.
select test.denied(format('select public.create_recovery(%L)', test.uid(303)), 'sin_permiso', 'un jugador no recupera cuentas ajenas');
select test.login(301);
select public.set_member_role(test.get('g3')::uuid, test.uid(302), 'admin');
select test.login(302);
select test.denied(format('select public.create_recovery(%L)', test.uid(303)), 'sin_permiso', 'un administrador de sala tampoco');
select test.login(301);
select test.denied(format('select public.create_recovery(%L)', test.uid(304)), 'sin_permiso', 'ni la dueña fuera de sus salas');
select test.denied(format('select public.create_recovery(%L)', test.uid(301)), 'sin_permiso', 'ni sobre otra cuenta dueña');
select test.put('r1', public.create_recovery(test.uid(303)));
select test.put('r2', public.create_recovery(test.uid(303)));
set role service_role;
select test.denied(format('select public.recovery_claim(%L)', test.get('r1')), 'enlace_no_valido', 'un enlace nuevo invalida el anterior');
select test.ok(public.recovery_claim(test.get('r2')) = test.uid(303), 'el enlace identifica la cuenta');
select test.denied(format('select public.recovery_claim(%L)', test.get('r2')), 'enlace_no_valido', 'y es de un solo uso');

-- Envío tardío.
set role authenticated;
select test.login(301);
insert into public.championships (group_id, name) values (test.get('g3')::uuid, 'Copa tardía');
select test.put('c3', (select id::text from public.championships where name = 'Copa tardía'));
insert into public.championship_stages (championship_id, stage_id, position, closes_at) values (test.get('c3')::uuid, 'valleseco-artenara', 1, now() + interval '1 day');
select public.publish_championship(test.get('c3')::uuid);
select test.login(302);
insert into public.championship_entries (championship_id, car_id) values (test.get('c3')::uuid, 'peugiot-208-r4');
select test.put('t1', public.start_attempt((select id from public.championship_stages where championship_id = test.get('c3')::uuid))::text);
reset role;
update public.stage_attempts set started_at = now() - interval '40 minutes' where id = test.get('t1')::uuid;
set role authenticated;
select test.ok(public.submit_attempt(test.get('t1')::uuid, 600000, 0, test.splits(600000)) = 'revision', 'un envío muy tardío queda en revisión');
select test.ok((select flags from public.stage_attempts where id = test.get('t1')::uuid) = '{envio_tardio}', 'con su motivo');
reset role;
