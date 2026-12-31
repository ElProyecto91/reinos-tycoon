-- Avisos: uno solo por jornada, cuando han acabado todos, y nadie lee los dispositivos de nadie.
\pset tuples_only on
\pset format unaligned
create schema if not exists net;
create table net.calls (url text, body jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 2000) returns bigint language sql as
$$ insert into net.calls values (url, body); select 1::bigint $$;
create function test.calls() returns int language sql volatile security definer as $$ select count(*)::int from net.calls $$;
create function test.notices() returns int language sql volatile security definer as $$ select count(*)::int from app.day_notices where day_id in (select id from public.league_days where league_id = test.get('l')::uuid) $$;
create function test.three(d int, ms int) returns void language plpgsql as $$ begin for i in 0..2 loop perform test.lap(d, 'peugiot-208-r4', ms + i * 100); end loop; end $$;
insert into auth.users (id, raw_user_meta_data) select test.uid(n), jsonb_build_object('display_name', 'Aviso ' || n) from generate_series(701, 704) n;
insert into public.app_admins values (test.uid(701));
select test.at('2027-08-02 10:00:00+02');

set role anon;
select test.denied($$select public.push_on('https://fcm.googleapis.com/x', repeat('A', 87), repeat('A', 22))$$, 'permission denied', 'sin sesión no se apunta un dispositivo');
set role authenticated;
select test.login(701);
select test.denied('select public.push_keys()', 'permission denied', 'un jugador no ve las claves del servicio');
select test.denied('select public.push_claim()', 'permission denied', 'ni los avisos por enviar');
select test.denied(format('select public.push_done(%L)', gen_random_uuid()), 'permission denied', 'ni los da por enviados');
select test.denied('select * from app.push_devices', 'permission denied', 'ni los dispositivos de los demás');
select test.denied($$select public.push_on('https://fcm.googleapis.com.malo.com/x', repeat('A', 87), repeat('A', 22))$$, 'dispositivo_no_valido', 'solo valen los servicios de los navegadores');
select test.denied($$select public.push_on('http://127.0.0.1/x', repeat('A', 87), repeat('A', 22))$$, 'dispositivo_no_valido', 'y no una dirección interna');
select public.push_on('https://fcm.googleapis.com/fcm/send/uno', repeat('A', 87), repeat('A', 22)) \g /dev/null
select test.login(702);
select public.push_on('https://updates.push.services.mozilla.com/wpush/v2/dos', repeat('B', 87), repeat('B', 22)) \g /dev/null
select public.push_off('https://fcm.googleapis.com/fcm/send/uno') \g /dev/null
reset role;
select test.ok((select count(*) = 2 from app.push_devices), 'nadie quita los avisos de otra persona');
set role service_role;
select test.ok(public.push_keys('pub', '{"d":"x"}', 'https://ejemplo.supabase.co/functions/v1/avisos') ->> 'public' = 'pub', 'la función guarda sus claves la primera vez');
select test.ok(public.push_keys('otra', '{"d":"y"}', 'https://malo') ->> 'public' = 'pub', 'y ya no se pueden cambiar');
set role authenticated;

select test.login(701);
select test.put('g7', public.create_group('Avisos')::text);
select test.put('inv7', public.create_invitation(test.get('g7')::uuid, 10, 24));
select test.login(702); select public.redeem_invitation(test.get('inv7')) \g /dev/null
select test.login(703); select public.redeem_invitation(test.get('inv7')) \g /dev/null
select test.login(701);
select test.put('l', public.create_league(test.get('g7')::uuid, 'Liga avisada', 5, '2027-08-02', '{"garage":1}')::text);
select test.login(702); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.login(703); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null
select test.login(701); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}') \g /dev/null

select test.three(1, 55000) \g /dev/null
select test.login(702); select test.three(1, 56000) \g /dev/null
select test.login(703); select test.lap(1, 'peugiot-208-r4', 57000) \g /dev/null
select test.lap(1, 'peugiot-208-r4', 57100) \g /dev/null
select test.ok(test.notices() = 0 and test.calls() = 0, 'mientras a alguien le quede un intento no se avisa');
select test.lap(1, 'peugiot-208-r4', 57200) \g /dev/null
select test.ok(test.notices() = 1 and test.calls() = 1, 'al gastarse el último intento sale el aviso, una vez');
reset role;
select test.ok((select url = 'https://ejemplo.supabase.co/functions/v1/avisos' and body = '{"action":"repartir"}' from net.calls), 'y despierta a la función sin contarle nada');
set role authenticated;
-- La administración devuelve un intento y se vuelve a correr.
select test.login(701); select public.review_league_attempt(test.get('ultimo')::uuid, 'anulado') \g /dev/null
select test.login(703); select test.lap(1, 'peugiot-208-r4', 57300) \g /dev/null
select test.ok(test.notices() = 1 and test.calls() = 1, 'repetir un intento anulado no avisa otra vez');

set role service_role;
create temp table claim as select public.push_claim() as c;
select test.ok((select jsonb_array_length(c) = 1 and jsonb_array_length(c -> 0 -> 'devices') = 2 and c -> 0 ->> 'league' = 'Liga avisada' from claim), 'va a los dispositivos de los participantes');
select test.ok(public.push_claim() = '[]', 'dos repartos a la vez no lo envían dos veces');
reset role; select test.pass('3 minutes');
set role service_role;
select test.ok(jsonb_array_length(public.push_claim()) = 1, 'si el reparto se quedó a medias, se puede reintentar');
select public.push_done((select (c -> 0 ->> 'day_id')::uuid from claim), '{https://fcm.googleapis.com/fcm/send/uno}') \g /dev/null
reset role; select test.pass('3 minutes');
select test.ok(public.push_claim() = '[]' and (select count(*) = 1 from app.push_devices), 'enviado no se repite, y el dispositivo dado de baja se borra');

-- Un fallo del servicio de avisos no puede costarle el tiempo a nadie.
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 2000) returns bigint language plpgsql as
$$ begin raise exception 'caído'; end $$;
select test.at('2027-08-03 10:00:00+02');
set role authenticated;
select test.login(701); select test.three(2, 55000) \g /dev/null
select test.login(702); select test.three(2, 56000) \g /dev/null
select test.login(703); select test.three(2, 57000) \g /dev/null
reset role;
select test.ok((select count(*) = 9 from public.league_attempts where day_id = test.day(2) and status = 'valido'), 'si el aviso falla, el tiempo se guarda igual');

-- Quien se va de la sala deja de hacer esperar; y su dispositivo ya no recibe nada.
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 2000) returns bigint language sql as
$$ insert into net.calls values (url, body); select 1::bigint $$;
select test.at('2027-08-04 10:00:00+02');
set role authenticated;
select test.login(701); select test.three(3, 55000) \g /dev/null
select test.login(703); select test.three(3, 57000) \g /dev/null
select test.ok(test.calls() = 1, 'falta una persona: no se avisa');
select test.login(701); select public.expel_member(test.get('g7')::uuid, test.uid(702)) \g /dev/null
select test.ok(test.calls() = 2, 'si era la única que faltaba y sale de la sala, se avisa al resto');
set role service_role;
select test.ok((select jsonb_array_length(d -> 'devices') = 0 from jsonb_array_elements(public.push_claim()) d where (d ->> 'n')::int = 3), 'y a quien salió no le llega');
reset role;
