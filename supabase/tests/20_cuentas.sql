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

-- Enlaces de entrada: el propio, siempre; el de otra persona, solo quien administra todas sus salas, y a la vista.
select test.denied(format('select public.entry_link(%L)', test.uid(303)), 'sin_permiso', 'un jugador no entra por otro');
select test.login(301);
select public.set_member_role(test.get('g3')::uuid, test.uid(302), 'admin');
select test.put('g4', public.create_group('Otra sala')::text);
select test.put('i4', public.create_invitation(test.get('g4')::uuid, 1, 1));
select test.login(303);
select public.redeem_invitation(test.get('i4'));
select test.login(302);
select test.denied(format('select public.entry_link(%L)', test.uid(303)), 'sin_permiso', 'ni quien administra solo una de sus salas');
select test.denied(format('select public.entry_link(%L)', test.uid(301)), 'sin_permiso', 'ni sobre la persona dueña');
select test.login(301);
select test.denied(format('select public.entry_link(%L)', test.uid(304)), 'sin_permiso', 'ni sobre alguien de fuera');
select test.put('r1', public.entry_link(test.uid(303)));
select test.put('r2', public.entry_link(test.uid(303)));
select test.ok((select count(*) from public.comments where group_id = test.get('g3')::uuid and body like '%Nuevo 303 vuelva a entrar%') = 2, 'y queda anunciado en la charla de su sala');
select test.login(303);
select test.put('r3', public.entry_link());
set role service_role;
select test.denied(format('select public.recovery_claim(%L)', test.get('r1')), 'enlace_no_valido', 'un enlace nuevo invalida el anterior');
select test.ok(public.recovery_claim(test.get('r2')) = test.uid(303), 'el enlace identifica la cuenta');
select test.denied(format('select public.recovery_claim(%L)', test.get('r2')), 'enlace_no_valido', 'y es de un solo uso');
select test.ok(public.recovery_claim(test.get('r3')) = test.uid(303), 'el enlace propio sigue valiendo aunque un administrador cree otro');

-- Ligas con enlace: cualquiera con cuenta crea la suya, con su sala.
set role anon;
select test.denied('select public.open_signup()', 'permission denied', 'sin sesión no se gastan altas');
select test.denied($$select public.open_signup('1.1.1.1')$$, 'permission denied', 'ni diciendo de dónde se viene');
select test.denied($$select public.signup_preview('x')$$, 'permission denied', 'ni se miran enlaces');
select test.denied($$select public.new_league('Liga', 7, current_date)$$, 'permission denied', 'ni se crean ligas');
set role authenticated;
select test.login(305);
select test.denied('select public.open_signup()', 'permission denied', 'un jugador tampoco gasta altas');
select test.denied($$select public.open_signup('1.1.1.1')$$, 'permission denied', 'ni con la versión nueva');
select test.denied($$select public.new_league('Li', 7, current_date)$$, '.', 'nombre corto, no');
select test.put('l5', public.new_league('Liga de los viernes por la noche en la cumbre', 7, (now() at time zone 'Europe/Madrid')::date, '{"retire":"critico"}')::text);
select test.put('g5', (select group_id::text from public.leagues where id = test.get('l5')::uuid));
select test.ok((select name from public.private_groups where id = test.get('g5')::uuid) like 'Liga de los viernes por la noche en la c%', 'la liga trae su sala');
select test.ok((select count(*) = 1 and bool_and(role = 'admin') from public.group_members where group_id = test.get('g5')::uuid), 'y quien la crea la administra');
select test.ok((select config ->> 'retire' from public.leagues where id = test.get('l5')::uuid) = 'critico', 'con sus reglas');
select test.denied($$select public.create_group('Sala')$$, 'sin_permiso', 'sin poder crear salas sueltas');
select test.put('i5', public.create_invitation(test.get('g5')::uuid, 50, 720));
select test.login(306);
select test.ok((select count(*) from public.leagues where id = test.get('l5')::uuid) = 0, 'sin enlace la liga no se ve');
select test.denied(format('select public.join_league(%L, %L)', test.get('l5'), '{toyoda-yariz-r2,bmv-m3-e30}'), 'sin_permiso', 'ni se entra');
set role service_role;
select test.ok((select p ->> 'name' = 'Liga de los viernes por la noche en la cumbre' and p ->> 'host' = 'Nuevo 305' and (p ->> 'days')::int = 7 and (p ->> 'players')::int = 1 from public.signup_preview(test.get('i5')) p), 'el enlace enseña la liga y quién invita');
select test.ok(public.signup_preview('inventado') is null, 'un enlace inventado no enseña nada');
select public.signup_claim(test.get('i5'), test.uid(306));
set role authenticated;
select public.join_league(test.get('l5')::uuid, '{toyoda-yariz-r2,bmv-m3-e30}');
select test.ok((select count(*) from public.league_players where league_id = test.get('l5')::uuid) = 1, 'con enlace se entra y se corre');
select test.denied(format('select public.create_invitation(%L, 50, 720)', test.get('g5')), 'sin_permiso', 'invita solo quien administra');
select test.login(305);
select public.new_league('Liga ' || n, 3, (now() at time zone 'Europe/Madrid')::date) from generate_series(2, 5) n;
select test.denied($$select public.new_league('Liga 6', 3, (now() at time zone 'Europe/Madrid')::date)$$, 'demasiadas_ligas', 'cinco ligas en juego por persona como mucho');
set role service_role;
do $$ begin for i in 1..60 loop perform public.open_signup(); end loop; end $$;
select test.denied('select public.open_signup()', 'demasiadas_altas', 'las altas sin invitación tienen tope diario');
do $$ begin for i in 1..10 loop perform public.open_signup('10.0.0.1'); end loop; end $$;
select test.denied($$select public.open_signup('10.0.0.1')$$, 'demasiadas_altas', 'diez altas al día desde un mismo sitio');
select public.open_signup('10.0.0.2') \g /dev/null
select test.ok(true, 'quien gasta las suyas no deja a los demás sin crear ligas');
do $$ begin for i in 1..9 loop perform public.open_signup(''); end loop; perform public.open_signup(null); end $$;
select test.denied($$select public.open_signup(null)$$, 'demasiadas_altas', 'si no se sabe de dónde viene, también hay tope');
do $$ begin for i in 1..119 loop perform public.open_signup('10.0.1.' || i); end loop; end $$;
select test.denied($$select public.open_signup('10.0.2.1')$$, 'demasiadas_altas', 'cambiar de dirección sin parar topa con el límite general');
reset role;
select test.ok((select n = 200 from app.open_signups) and (select bool_and(origin ~ '^[0-9a-f]{64}$') from app.signup_origins), 'de la dirección solo queda un resumen');
set role authenticated;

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
