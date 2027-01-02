-- Ligas: calendario, intentos, daños, taller, créditos, mejoras, votación, cierre, cambio de hora y permisos.
\pset tuples_only on
\pset format unaligned

create table test.clock (t timestamptz not null);
insert into test.clock values ('2027-03-26 10:00:00+01');
create or replace function app.clock() returns timestamptz language sql volatile set search_path = '' as $$ select t from test.clock $$;
create function test.at(p text) returns void language sql security definer as $$ update test.clock set t = p::timestamptz $$;
create function test.pass(p interval) returns void language sql security definer as $$ update test.clock set t = t + p $$;
create function test.day(k int) returns uuid language sql stable security definer as $$ select id from public.league_days where league_id = test.get('l')::uuid and n = k $$;
create function test.wear(p jsonb default '{}') returns jsonb language sql as $$ select app.new_wear() || p $$;
create function test.parts3(ms int) returns int[] language sql as $$ select array[ms / 3, ms * 2 / 3, ms] $$;
-- Corre un intento entero: salida, el tiempo que dura y envío.
create function test.lap(d int, car text, ms int, w jsonb default '{}', flags text[] default '{}') returns text language plpgsql as $$
declare a jsonb;
begin
  a := public.league_start(test.day(d), car);
  perform test.put('ultimo', a ->> 'id');
  perform test.pass(interval '20 seconds');
  perform public.league_go((a ->> 'id')::uuid);
  perform test.pass(make_interval(secs => ms / 1000.0 + 4));
  return public.league_submit((a ->> 'id')::uuid, ms, 0, test.parts3(ms), flags, (a -> 'wear') || w);
end $$;
create function test.retire(d int, car text, w jsonb, cause text default 'motor') returns text language plpgsql as $$
declare a jsonb;
begin
  a := public.league_start(test.day(d), car);
  perform test.put('ultimo', a ->> 'id');
  perform test.pass(interval '20 seconds');
  return public.league_retire((a ->> 'id')::uuid, array[17000], cause, (a -> 'wear') || w);
end $$;
create function test.car(u int, c text) returns public.league_cars language sql stable security definer as $$
  select * from public.league_cars where league_id = test.get('l')::uuid and user_id = test.uid(u) and car_id = c $$;
create function test.noche(d date) returns timestamptz language sql stable security definer as $$ select app.midnight(d) $$;
create function test.saldo(u int) returns int language sql volatile security definer as $$ select app.balance(test.get('l')::uuid, test.uid(u)) $$;

insert into auth.users (id, raw_user_meta_data) values
  (test.uid(501), '{"display_name":"Dácil"}'), (test.uid(502), '{"display_name":"Nira"}'), (test.uid(503), '{"display_name":"Yeray"}'),
  (test.uid(504), '{"display_name":"Airam"}'), (test.uid(505), '{"display_name":"Fuera"}');
insert into public.app_admins values (test.uid(501));
set role authenticated;
select test.login(501);
select test.put('g5', public.create_group('Liga de amigos')::text);
select test.put('inv5', public.create_invitation(test.get('g5')::uuid, 10, 24));
select test.login(502); select public.redeem_invitation(test.get('inv5')) \g /dev/null
select test.login(503); select public.redeem_invitation(test.get('inv5')) \g /dev/null
select test.login(504); select public.redeem_invitation(test.get('inv5')) \g /dev/null

-- Creación
select test.denied(format('select public.create_league(%L, %L, 5, %L)', test.get('g5'), 'Liga pirata', '2027-03-26'), 'sin_permiso', 'solo quien administra crea ligas');
select test.login(501);
select test.denied(format('select public.create_league(%L, %L, 5, %L)', test.get('g5'), 'Pasado', '2027-03-25'), 'fecha_no_valida', 'una liga no empieza ayer');
select test.denied(format('select public.create_league(%L, %L, 5, %L, %L)', test.get('g5'), 'Trampa', '2027-03-26', '{"prizes":[-5]}'), 'reglas_no_validas', 'los premios negativos no valen');
select test.denied(format('select public.create_league(%L, %L, 5, %L, %L)', test.get('g5'), 'Trampa', '2027-03-26', '{"repair":{"leve":0}}'), 'reglas_no_validas', 'ni un taller sin tiempos');
select test.put('l', public.create_league(test.get('g5')::uuid, 'Liga de marzo', 5, '2027-03-26')::text);
select test.ok((select count(*) = 5 and count(distinct sprint_id) = 5 and min(on_date) = '2027-03-26' and max(on_date) = '2027-03-30' from public.league_days where league_id = test.get('l')::uuid), 'un tramo distinto cada día natural');
-- La noche del 27 al 28 de marzo de 2027 se adelanta el reloj: ese domingo dura 23 horas.
select test.ok((select closes_at - starts_at = interval '23 hours' from public.league_days where id = test.day(3)), 'el día del cambio a verano dura 23 horas');
select test.ok((select closes_at = '2027-03-28 22:00:00+00' from public.league_days where id = test.day(3)), 'y cierra a medianoche de Madrid');
select test.ok(test.noche('2027-11-01') - test.noche('2027-10-31') = interval '25 hours', 'el del cambio a invierno dura 25');

-- Inscripción
select test.login(502);
select test.denied(format('select public.join_league(%L, %L)', test.get('l'), '{peugiot-208-r4}'), 'garaje_no_valido', 'hay que elegir los coches que dicen las reglas');
select test.denied(format('select public.join_league(%L, %L)', test.get('l'), '{peugiot-208-r4,peugiot-208-r4}'), 'garaje_no_valido', 'y que sean distintos');
select public.join_league(test.get('l')::uuid, '{peugiot-208-r4,bmv-m3-e30}') \g /dev/null
select test.denied(format('select public.join_league(%L, %L)', test.get('l'), '{peugiot-208-r4,bmv-m3-e30}'), 'ya_inscrito', 'solo una inscripción');
select test.login(503); select public.join_league(test.get('l')::uuid, '{skoba-favia-r2,peugiot-208-r4}') \g /dev/null
select test.login(504); select public.join_league(test.get('l')::uuid, '{toyoda-yariz-r2,peugiot-208-r4}') \g /dev/null
select test.login(505);
select test.denied(format('select public.join_league(%L, %L)', test.get('l'), '{skoba-favia-r2,peugiot-208-r4}'), 'sin_permiso', 'quien no es de la sala no entra');
select test.denied(format('select public.league_state(%L)', test.get('l')), 'sin_permiso', 'ni ve la liga');
select test.ok((select count(*) = 0 from public.league_days), 'ni sus jornadas');

-- Jornada 1. Tres intentos de Nira: el mejor es el segundo, y solo cuentan sus daños.
select test.login(502);
select test.denied(format('select public.league_start(%L, %L)', test.day(2), 'peugiot-208-r4'), 'jornada_cerrada', 'la jornada de mañana aún no se corre');
select test.denied(format('select public.league_start(%L, %L)', test.day(1), 'skoba-favia-r2'), 'garaje_no_valido', 'solo con un coche propio');
select test.ok(test.lap(1, 'peugiot-208-r4', 58420, '{"motor":90,"carroceria":80}') = 'valido', 'primer intento');
select test.denied(format('select public.league_start(%L, %L)', test.day(1), 'bmv-m3-e30'), 'coche_bloqueado', 'los tres intentos son con el mismo coche');
select test.denied(format('select public.league_repair(%L, %L, %L)', test.get('l'), 'peugiot-208-r4', '{motor}'), 'coche_en_jornada', 'entre intentos no hay taller');
select test.ok((test.car(502, 'peugiot-208-r4')).wear = test.wear(), 'los daños no se aplican hasta acabar');
select test.ok(test.lap(1, 'peugiot-208-r4', 55810, '{"suspension_del":45,"direccion":20,"radiador":8}') = 'valido', 'segundo intento');
select test.ok((select wear_start = test.wear() from public.league_attempts where user_id = test.uid(502) and n = 2), 'sale igual que el primero: nada se acumula');
select test.ok(test.lap(1, 'peugiot-208-r4', 57130, '{"neumaticos":60}') = 'valido', 'tercer intento');
select test.denied(format('select public.league_start(%L, %L)', test.day(1), 'peugiot-208-r4'), 'sin_intentos', 'el cuarto intento se rechaza');
select test.ok((test.car(502, 'peugiot-208-r4')).wear = test.wear('{"suspension_del":45,"direccion":20,"radiador":8}'), 'el coche queda con los daños de la mejor vuelta y solo esos');
select test.ok((select (r ->> 'best_ms')::int = 55810 and (r ->> 'second_ms')::int = 57130 from jsonb_array_elements(public.league_day(test.day(1)) -> 'ranking') r), 'el tiempo oficial es el mejor de los tres');

-- Reenvío tras un corte: no cambia nada. Y nadie toca lo ajeno.
select test.ok(public.league_submit(test.get('ultimo')::uuid, 57130, 0, test.parts3(57130), '{}', test.wear('{"neumaticos":60}')) = 'valido', 'reenviar el mismo tiempo es inofensivo');
select test.denied(format('select public.league_submit(%L, 50000, 0, %L)', test.get('ultimo'), '{16000,33000,50000}'), 'intento_ya_enviado', 'pero no se puede cambiar');
select test.login(503);
select test.denied(format('select public.league_submit(%L, 57130, 0, %L)', test.get('ultimo'), '{19000,38000,57130}'), 'sin_permiso', 'nadie envía el tiempo de otro');
select test.denied('update public.league_attempts set drive_ms = 1', 'permission denied', 'ni lo escribe a mano');
select test.denied($$insert into public.league_credits (league_id, user_id, key, kind, amount, created_at) values (gen_random_uuid(), gen_random_uuid(), 'x', 'puesto', 999, now())$$, 'permission denied', 'nadie se ingresa créditos');
select test.denied($$update public.league_cars set wear = '{}'$$, 'permission denied', 'nadie se arregla el coche a mano');
select test.denied('insert into public.league_votes values (gen_random_uuid(), gen_random_uuid(), true)', 'permission denied', 'nadie vota por fuera');
select test.denied('select app.league_tick(null)', 'permission denied', 'el cierre no se llama desde fuera');
select test.denied('select app.clock()', 'permission denied', 'ni el reloj');
select test.ok((select count(*) = 0 from public.league_cars where user_id <> test.uid(503)), 'el garaje ajeno no se ve');

-- Yeray: un intento interrumpido (recarga), otro sospechoso y otro bueno.
select test.put('roto', public.league_start(test.day(1), 'skoba-favia-r2') ->> 'id');
select test.denied(format('select public.league_start(%L, %L)', test.day(1), 'skoba-favia-r2'), 'intento_abierto', 'doble pulsación: no gasta dos intentos');
select public.league_drop(test.day(1)) \g /dev/null
select test.put('y2', public.league_start(test.day(1), 'skoba-favia-r2') ->> 'id');
select test.ok((select status = 'no_terminado' from public.league_attempts where id = test.get('roto')::uuid), 'tras recargar, el intento a medias se da por perdido');
select test.denied(format('select public.league_submit(%L, 52000, 0, %L)', test.get('roto'), '{17000,34000,52000}'), 'fuera_de_plazo', 'y ya no se puede enviar');
select test.pass('30 seconds');
select test.ok(public.league_submit(test.get('y2')::uuid, 52000, 0, test.parts3(52000), '{}', test.wear()) = 'no_valido', 'un tiempo más largo que el reloj del servidor no vale');
select test.denied(format('select public.league_vote(%L, true)', test.day(1)), 'faltan_intentos', 'no se vota hasta que todos acaben');
select test.ok(test.lap(1, 'skoba-favia-r2', 30000) = 'revision', 'una marca demasiado buena queda señalada');
select test.ok((select 'tiempo_sospechoso' = any (flags) from public.league_attempts where user_id = test.uid(503) and n = 3), 'con su aviso');
select test.denied(format('select public.review_league_attempt(%L, %L)', test.get('ultimo'), 'valido'), 'sin_permiso', 'nadie se revisa a sí mismo');
select test.login(501);
select public.review_league_attempt(test.get('ultimo')::uuid, 'anulado') \g /dev/null
select test.login(503);
select test.ok(test.lap(1, 'skoba-favia-r2', 55810, '{"motor":80,"frenos_del":31}') = 'valido', 'devuelto por quien administra, se repite');

-- Airam empata a tiempo con Nira y Yeray; Nira gana por el segundo intento.
select test.login(504);
select test.ok(test.lap(1, 'toyoda-yariz-r2', 55810) = 'valido' and test.lap(1, 'toyoda-yariz-r2', 58000) = 'valido', 'dos intentos de Airam');
select test.ok((select string_agg(r ->> 'name', ',') = 'Nira,Airam,Yeray' from jsonb_array_elements(public.league_day(test.day(1)) -> 'ranking') r), 'el empate se deshace por el segundo tiempo');

-- Cierre natural: nadie entra durante dos días. Airam se quedó en dos intentos.
select test.at('2027-03-27 00:00:30+01');
select test.login(502);
select test.denied(format('select public.league_start(%L, %L)', test.day(1), 'peugiot-208-r4'), 'jornada_cerrada', 'pasada la medianoche ya no se corre la de ayer');
select public.league_state(test.get('l')::uuid) \g /dev/null
select test.ok((select status = 'cerrada' and closed_by = 'horario' and closed_at = closes_at from public.league_days where id = test.day(1)), 'la jornada se cierra sola, aunque falten intentos y votos');
select test.ok((select count(*) = 1 from public.league_days where status = 'abierta'), 'y queda una sola abierta');
select test.ok(test.saldo(502) = 525 and test.saldo(504) = 350 and test.saldo(503) = 250, 'premios: 500+25, 350 sin extra y 250 (un intento no terminado no da el extra)');
select public.league_state(test.get('l')::uuid) \g /dev/null
select public.league_state(test.get('l')::uuid) \g /dev/null
select test.ok(test.saldo(502) = 525, 'consultar otra vez no vuelve a pagar');
reset role;
select test.denied(format('insert into public.league_credits (league_id, user_id, key, kind, amount, created_at) values (%L, %L, %L, %L, 500, now())', test.get('l'), test.uid(502), 'dia:1:puesto', 'puesto'), 'duplicate key', 'ni la propia base admite un premio repetido');
select test.denied(format('update public.league_days set status = %L where id = %L', 'abierta', test.day(3)), 'league_one_open_day', 'ni dos jornadas abiertas');
set role authenticated;

-- Taller: tiempo real, en paralelo, sin nadie conectado.
select test.login(502);
select test.denied(format('select public.league_repair(%L, %L, %L)', test.get('l'), 'peugiot-208-r4', '{ruedas}'), 'nada_que_reparar', 'pieza inventada');
select test.ok(public.league_repair(test.get('l')::uuid, 'peugiot-208-r4', '{suspension_del,direccion}') = '2027-03-27 00:15:30+01', 'dos piezas a la vez tardan lo que la más larga: 15 minutos');
select test.denied(format('select public.league_start(%L, %L)', test.day(2), 'peugiot-208-r4'), 'coche_en_taller', 'un coche en el taller no corre');
select test.denied(format('select public.league_repair(%L, %L, %L)', test.get('l'), 'peugiot-208-r4', '{radiador}'), 'coche_en_taller', 'ni entra dos veces');
select test.denied(format('select public.league_upgrade(%L, %L, %L)', test.get('l'), 'peugiot-208-r4', 'motor'), 'coche_en_taller', 'ni se mejora');
select test.at('2027-03-27 00:15:29+01');
select test.denied(format('select public.league_start(%L, %L)', test.day(2), 'peugiot-208-r4'), 'coche_en_taller', 'un segundo antes sigue dentro');
select test.at('2027-03-27 09:00:00+01');
select test.ok((select (c ->> 'repair_until') is null and c -> 'wear' = test.wear('{"radiador":8}') from jsonb_array_elements(public.league_state(test.get('l')::uuid) -> 'cars') c where c ->> 'car_id' = 'peugiot-208-r4'), 'por la mañana está listo, aunque nadie tuviera el juego abierto');
select test.ok((select created_at = '2027-03-27 00:15:30+01' from public.league_log where kind = 'reparado'), 'y consta a su hora');
select test.login(503);
select test.ok(public.league_repair(test.get('l')::uuid, 'skoba-favia-r2', '{motor,frenos_del}') = '2027-03-27 10:00:00+01', 'un motor crítico, una hora');
select test.ok(public.league_start(test.day(2), 'peugiot-208-r4') ->> 'car_id' = 'peugiot-208-r4', 'mientras tanto se corre con el otro coche');

-- Mejoras
select test.login(502);
select test.denied(format('select public.league_upgrade(%L, %L, %L)', test.get('l'), 'bmv-m3-e30', 'turbo'), 'mejora_no_compatible', 'un atmosférico no lleva turbo');
select test.denied(format('select public.league_upgrade(%L, %L, %L)', test.get('l'), 'skoba-favia-r2', 'motor'), 'garaje_no_valido', 'no se mejora un coche ajeno');
select test.ok(public.league_upgrade(test.get('l')::uuid, 'peugiot-208-r4', 'motor') = 1 and test.saldo(502) = 425, 'el primer nivel cuesta 100');
select test.ok(public.league_upgrade(test.get('l')::uuid, 'peugiot-208-r4', 'motor') = 2 and test.saldo(502) = 175, 'el segundo, 250');
select test.denied(format('select public.league_upgrade(%L, %L, %L)', test.get('l'), 'peugiot-208-r4', 'frenos'), 'limite_de_mejoras', 'el tope de la segunda jornada son dos niveles por coche');
select test.ok(public.league_upgrade(test.get('l')::uuid, 'bmv-m3-e30', 'admision') = 1, 'el otro coche tiene su propio tope');
select test.denied(format('select public.league_upgrade(%L, %L, %L)', test.get('l'), 'bmv-m3-e30', 'admision'), 'sin_creditos', 'sin saldo no hay mejora');
select test.ok(public.league_start(test.day(2), 'peugiot-208-r4') -> 'levels' = '{"motor":2}', 'el intento sale con las mejoras puestas');
select test.denied(format('select public.league_upgrade(%L, %L, %L)', test.get('l'), 'peugiot-208-r4', 'frenos'), 'coche_en_jornada', 'a mitad de jornada no se mejora');
select public.league_extra(test.get('l')::uuid, 'faldillas') \g /dev/null
select test.ok(test.saldo(502) = 25, 'los detalles estéticos también se pagan');
select test.denied(format('select public.league_extra(%L, %L)', test.get('l'), 'faldillas'), 'nivel_maximo', 'y solo una vez');

-- Sin cobertura: el tiempo llega veinte minutos tarde y se acepta, señalado.
select test.login(503);
select test.pass('21 minutes');
select public.league_state(test.get('l')::uuid) \g /dev/null
select test.ok(public.league_submit((select id from public.league_attempts where status = 'en_curso' and user_id = test.uid(503)), 53000, 0, test.parts3(53000), '{}', test.wear()) = 'revision', 'un tiempo que llega tarde por falta de cobertura entra, señalado');
select test.login(502);
select public.league_drop(test.day(2)) \g /dev/null
select test.ok((select count(*) = 0 from public.league_attempts where status = 'en_curso'), 'un intento a medias lo da por perdido su piloto');

-- Votación
select test.ok(test.lap(2, 'peugiot-208-r4', 56000) || test.lap(2, 'peugiot-208-r4', 56500) = 'validovalido', 'Nira acaba');
select test.login(503); select test.ok(test.lap(2, 'peugiot-208-r4', 54000) || test.lap(2, 'peugiot-208-r4', 54100) = 'validovalido', 'Yeray acaba');
select test.denied(format('select public.league_vote(%L, true)', test.day(2)), 'faltan_intentos', 'falta Airam: no hay votación');
select test.login(504); select test.ok(test.lap(2, 'toyoda-yariz-r2', 57000) || test.lap(2, 'toyoda-yariz-r2', 57100) || test.lap(2, 'toyoda-yariz-r2', 57200) = 'validovalidovalido', 'Airam acaba');
select test.ok(not public.league_vote(test.day(2), true), 'un voto a favor no basta');
select test.login(502); select test.ok(not public.league_vote(test.day(2), true), 'dos de tres tampoco: falta un voto');
select test.login(503); select test.ok(not public.league_vote(test.day(2), false), 'un NO mantiene la jornada');
select test.ok((select status = 'abierta' from public.league_days where id = test.day(2)), 'sigue abierta');
select test.login(502); select test.ok(not public.league_vote(test.day(2), true) and (select count(*) = 3 from public.league_votes), 'votar dos veces no suma dos votos');
select test.login(501);
select test.denied(format('select public.league_vote(%L, true)', test.day(2)), 'sin_permiso', 'quien no corre no vota');
select public.league_set_active(test.get('l')::uuid, test.uid(503), false) \g /dev/null
select test.ok((select status = 'abierta' from public.league_days where id = test.day(2)), 'marcar inactivo a quien votó NO no fabrica una unanimidad');
select public.league_set_active(test.get('l')::uuid, test.uid(503), true) \g /dev/null
select test.login(503);
select test.ok(public.league_vote(test.day(2), true), 'cambia a SÍ y se avanza');
select test.ok((select a.status = 'cerrada' and a.closed_by = 'votacion' and b.status = 'abierta' and b.closes_at = '2027-03-29 00:00:00+02' from public.league_days a, public.league_days b where a.id = test.day(2) and b.id = test.day(3)), 'la siguiente se abre ya y conserva su fecha de cierre');
select test.denied(format('select public.league_vote(%L, true)', test.day(2)), 'jornada_cerrada', 'una jornada no se avanza dos veces');
select test.ok((select count(*) = 1 from public.league_days where status = 'abierta'), 'y sigue habiendo una sola abierta');

-- Quien se va de la sala deja de contar en la próxima jornada, no en esta.
select test.login(501); select public.expel_member(test.get('g5')::uuid, test.uid(504)) \g /dev/null
select test.login(504);
select test.denied(format('select public.league_state(%L)', test.get('l')), 'sin_permiso', 'expulsado, ya no ve la liga');
-- Jornada 3 sin ningún intento: ni daños ni premios. Tres días sin que nadie entre se cierran de golpe.
select test.login(502);
select test.at('2027-03-30 12:00:00+02');
select public.league_state(test.get('l')::uuid) \g /dev/null
select test.ok((select count(*) filter (where status = 'cerrada') = 4 and count(*) filter (where status = 'abierta') = 1 from public.league_days), 'los días sin visitas se cierran al volver');
select test.ok((select count(*) = 2 from public.league_entries where day_id = test.day(4)), 'en la cuarta ya solo participan dos');
select test.ok((select count(*) = 0 from public.league_credits where day_id in (test.day(3), test.day(4))), 'sin tiempos no hay premios');
select test.ok((test.car(502, 'peugiot-208-r4')).wear = test.wear('{"radiador":8}'), 'ni daños inventados');

-- Salir a las 23:59 y llegar pasada la medianoche cuenta.
select test.at('2027-03-30 23:59:30+02');
select test.put('tarde', public.league_start(test.day(5), 'bmv-m3-e30') ->> 'id');
select public.league_go(test.get('tarde')::uuid) \g /dev/null
select test.at('2027-03-31 00:00:40+02');
select test.login(503);
select public.league_state(test.get('l')::uuid) \g /dev/null
select test.ok((select status = 'abierta' from public.league_days where id = test.day(5)), 'con alguien en el tramo se le espera');
select test.login(502);
select test.ok(public.league_submit(test.get('tarde')::uuid, 56000, 0, test.parts3(56000), '{}', test.wear()) = 'valido', 'su tiempo entra');
select test.ok((select status = 'finalizada' from public.leagues where id = test.get('l')::uuid), 'y con la última jornada acaba la liga');
select test.denied(format('select public.league_repair(%L, %L, %L)', test.get('l'), 'peugiot-208-r4', '{radiador}'), 'liga_cerrada', 'terminada, ya no se toca nada');
select test.ok((select r ->> 'name' = 'Nira' and (r ->> 'points')::int = 68 and (r ->> 'wins')::int = 2 from jsonb_array_elements(public.league_state(test.get('l')::uuid) -> 'standings') r limit 1), 'gana Nira: 25 + 18 + 25');
select test.ok((select sum(amount) from public.league_credits where user_id = test.uid(502)) = test.saldo(502), 'el saldo es la suma de los movimientos');

-- Empate total: mismo puesto y premio repartido.
select test.login(501);
select test.at('2027-04-01 10:00:00+02');
select test.put('l', public.create_league(test.get('g5')::uuid, 'Liga del empate', 3, '2027-04-01', '{"garage":1,"wet":0}')::text);
select test.login(502); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.login(503); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.ok(test.lap(1, 'peugiot-208-r4', 55000) = 'valido', 'Yeray, 55,000');
select test.login(502); select test.ok(test.lap(1, 'peugiot-208-r4', 55000) = 'valido', 'Nira, 55,000');
select test.at('2027-04-02 00:10:00+02');
select public.league_state(test.get('l')::uuid) \g /dev/null
select test.ok(test.saldo(502) = 425 and test.saldo(503) = 425 and (select count(*) = 2 from public.league_entries where day_id = test.day(1) and pos = 1 and points = 25), 'empate total: los dos primeros, con (500+350)/2 cada uno');
select test.login(501); select public.cancel_league(test.get('l')::uuid) \g /dev/null
select test.login(502);
select test.denied(format('select public.league_start(%L, %L)', test.day(2), 'peugiot-208-r4'), 'liga_cerrada', 'una liga cancelada no se corre');

-- Abandono por avería: opcional, lo elige quien crea la liga.
select test.login(501);
select test.denied(format('select public.create_league(%L, %L, 3, %L, %L)', test.get('g5'), 'Trampa', '2027-04-02', '{"retire":"siempre"}'), 'reglas_no_validas', 'la regla de abandono tiene que existir');
select test.put('l', public.create_league(test.get('g5')::uuid, 'Sin abandono', 3, '2027-04-02', '{"garage":1}')::text);
select test.login(502); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.denied(format('select test.retire(1, %L, %L)', 'peugiot-208-r4', '{"motor":100}'), 'estado_no_valido', 'sin la regla nadie abandona por avería');
select test.ok(test.lap(1, 'peugiot-208-r4', 55000, '{"motor":100}') = 'valido', 'y se llega a meta con el motor roto');
select test.login(501);
select test.put('l', public.create_league(test.get('g5')::uuid, 'Con abandono', 3, '2027-04-02', '{"garage":2,"retire":"critico"}')::text);
select test.login(502); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4,bmv-m3-e30}') \g /dev/null
select test.ok(test.retire(1, 'peugiot-208-r4', '{"motor":88}') = 'abandono', 'con la regla, el abandono queda anotado');
select test.ok((select status = 'abandono' and cause = 'motor' and total_ms is null and (wear_end ->> 'motor')::int = 88 from public.league_attempts where id = test.get('ultimo')::uuid), 'con su causa, su daño y sin tiempo');
select test.ok(public.league_retire(test.get('ultimo')::uuid, array[17000], 'motor', null) = 'abandono', 'reenviarlo no cambia nada');
select test.denied(format('select public.league_submit(%L, 50000, 0, %L)', test.get('ultimo'), '{16000,33000,50000}'), 'intento_ya_enviado', 'ni se convierte después en un tiempo');
select test.ok(test.lap(1, 'peugiot-208-r4', 55000, '{"direccion":80}') = 'no_valido', 'quien llega a meta con un daño que lo prohíbe no puntúa');
select test.ok(test.lap(1, 'peugiot-208-r4', 56000, '{"suspension_del":70}') = 'valido', 'el tercero llega');
select test.ok((test.car(502, 'peugiot-208-r4')).wear = test.wear('{"suspension_del":70}'), 'solo quedan los daños de la vuelta buena');
select test.denied(format('select public.league_start(%L, %L)', test.day(1), 'peugiot-208-r4'), 'sin_intentos', 'el abandono ha gastado su intento');
select test.at('2027-04-03 10:00:00+02');
select test.ok(test.lap(2, 'peugiot-208-r4', 55000) = 'valido', 'con 70 % aún puede salir');
select test.ok(test.saldo(502) = 500, 'sin tres tiempos no hay plus de participación');
reset role;
update public.league_cars set wear = test.wear('{"motor":76}') where league_id = test.get('l')::uuid and car_id = 'bmv-m3-e30';
set role authenticated;
select test.login(502);
select test.at('2027-04-04 10:00:00+02');
select public.league_state(test.get('l')::uuid) \g /dev/null
select test.denied(format('select public.league_start(%L, %L)', test.day(3), 'bmv-m3-e30'), 'coche_no_apto', 'con daño crítico no se toma la salida');
select public.league_repair(test.get('l')::uuid, 'bmv-m3-e30', '{motor}') \g /dev/null
select test.pass(interval '61 minutes');
select test.ok(test.retire(3, 'bmv-m3-e30', '{"motor":90}') || test.retire(3, 'bmv-m3-e30', '{"direccion":85}', 'direccion') = 'abandonoabandono', 'reparado, sale y abandona dos veces');
select test.ok((test.car(502, 'bmv-m3-e30')).wear = test.wear(), 'con un intento por delante aún no hay daños');
select test.ok(test.retire(3, 'bmv-m3-e30', '{"radiador":95}', 'radiador') = 'abandono', 'y tres');
select test.ok((test.car(502, 'bmv-m3-e30')).wear = test.wear('{"radiador":95}'), 'sin ninguna vuelta válida se aplican los daños del último abandono, y solo esos');
select test.ok(test.saldo(502) = 500 + 500, 'y ese día no hay premio');
select test.login(503);
select test.denied(format('select public.league_retire(%L, null, %L)', test.get('ultimo'), 'motor'), 'sin_permiso', 'nadie hace abandonar a otro');
reset role;

---------------------------------------------------------------- cielos
set role authenticated;
select test.login(501);
select test.at('2027-04-04 10:00:00+02');
select public.create_league(test.get('g5')::uuid, 'Cielos ' || n, 30, '2027-04-05') from generate_series(1, 20) n \g /dev/null
reset role;
select test.ok(count(distinct hour) = 6, 'las ligas sortean las seis luces') from public.league_days d join public.leagues l on l.id = d.league_id where l.name like 'Cielos %';
select test.ok(avg((hour = 'niebla')::int) between 0.03 and 0.18 and avg((hour = 'dia')::int) between 0.3 and 0.5, 'la niebla es la excepción y el día lo habitual') from public.league_days d join public.leagues l on l.id = d.league_id where l.name like 'Cielos %';
select test.ok(count(distinct hour) >= 3, 'la primera jornada no sale siempre con la misma luz') from public.league_days d join public.leagues l on l.id = d.league_id where l.name like 'Cielos %' and d.n = 1;

---------------------------------------------------------------- repetición conjunta
insert into public.group_members (group_id, user_id) values (test.get('g5')::uuid, test.uid(504)) on conflict do nothing;
set role authenticated;
select test.login(501);
select test.at('2027-05-10 10:00:00+02');
select test.put('l', public.create_league(test.get('g5')::uuid, 'Liga en vídeo', 3, '2027-05-10', '{"garage":1,"retire":"critico"}')::text);
select test.login(502); select public.join_league(test.get('l')::uuid, '{renolt-klio-r3}') \g /dev/null
select test.login(503); select public.join_league(test.get('l')::uuid, '{fort-fokus-wrc}') \g /dev/null
select test.login(504); select public.join_league(test.get('l')::uuid, '{opol-manda-400}') \g /dev/null
select test.login(502);
select test.lap(1, 'renolt-klio-r3', 56000) \g /dev/null
select test.ok(public.save_league_replay(test.get('ultimo')::uuid, 'gz:AAAA', '{"body":"#ffffff"}'), 'la repetición de una vuelta de liga se guarda');
select test.denied(format('select public.save_league_replay(%L, %L)', test.get('ultimo'), '<script>'), 'repeticion_no_valida', 'pero solo si es una repetición');
select test.denied(format('select public.league_replay(%L)', test.day(1)), 'quedan_intentos', 'con intentos por delante no se ve la conjunta');
select test.lap(1, 'renolt-klio-r3', 55000) \g /dev/null
select test.ok(public.save_league_replay(test.get('ultimo')::uuid, 'gz:BBBB'), 'si mejora, sustituye a la anterior');
select test.lap(1, 'renolt-klio-r3', 55500) \g /dev/null
select test.ok(not public.save_league_replay(test.get('ultimo')::uuid, 'gz:CCCC'), 'y si no mejora, no');
select test.login(503);
select test.denied(format('select public.save_league_replay(%L, %L)', test.get('ultimo'), 'gz:AAAA'), 'sin_permiso', 'nadie guarda la repetición de otro');
select test.denied(format('select public.league_replay(%L)', test.day(1)), 'quedan_intentos', 'que otro haya acabado no la abre');
select test.retire(1, 'fort-fokus-wrc', '{"motor":90}') \g /dev/null
select test.ok(public.save_league_replay(test.get('ultimo')::uuid, 'gz:DDDD'), 'quien abandona también sale');
select test.denied('select count(*) from public.league_replays', 'permission denied', 'la tabla no se puede leer por su cuenta');
select test.login(502);
select test.ok((select jsonb_array_length(r -> 'runs') = 2 and r #>> '{runs,0,data}' = 'gz:BBBB' and (r #>> '{runs,0,total_ms}')::int = 55000
  and r #>> '{runs,1,name}' = 'Yeray' and r #> '{runs,1,total_ms}' = 'null' and r -> 'missing' = '["Airam"]' and not (r #>> '{day,closed}')::boolean
  from public.league_replay(test.day(1)) r), 'gastados los tres, se ven todos juntos: el mejor de cada uno y quién falta');
select test.login(505);
select test.denied(format('select public.league_replay(%L)', test.day(1)), 'sin_permiso', 'quien no es de la sala no la ve');
select test.at('2027-05-11 00:10:00+02');
select test.login(504);
select test.ok(jsonb_array_length(public.league_replay(test.day(1)) -> 'runs') = 2, 'cerrado el día la ve toda la sala, haya corrido o no');
select test.denied(format('select public.league_replay(%L)', test.day(3)), 'quedan_intentos', 'las jornadas por venir no tienen');
select test.at('2027-06-20 10:00:00+02');
select test.login(501);
select test.put('l', public.create_league(test.get('g5')::uuid, 'Un mes después', 3, '2027-06-20', '{"garage":1}')::text);
select test.login(502); select public.join_league(test.get('l')::uuid, '{renolt-klio-r3}') \g /dev/null
select test.lap(1, 'renolt-klio-r3', 56000) \g /dev/null
select public.save_league_replay(test.get('ultimo')::uuid, 'gz:AAAA') \g /dev/null
reset role;
select test.ok(count(*) = 1, 'al mes se borran las repeticiones viejas') from public.league_replays;
