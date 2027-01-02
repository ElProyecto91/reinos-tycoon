#!/usr/bin/env bash
# Levanta un PostgreSQL temporal, aplica las migraciones y ejecuta las pruebas de seguridad.
set -euo pipefail
cd "$(dirname "$0")/.."
PGBIN="${PGBIN:-$(dirname "$(command -v initdb || ls /usr/lib/postgresql/*/bin/initdb | tail -1)")}"
DIR="$(mktemp -d)"
AS=()
if [ "$(id -u)" = 0 ]; then
  chown postgres "$DIR"
  AS=(runuser -u postgres --)
fi
cp -r migrations tests "$DIR/"
chmod -R a+rX "$DIR"
cd "$DIR"
"${AS[@]}" "$PGBIN/initdb" -D "$DIR/db" -U postgres -A trust >/dev/null
"${AS[@]}" "$PGBIN/pg_ctl" -D "$DIR/db" -o "-k $DIR -c listen_addresses=''" -l "$DIR/pg.log" -w start >/dev/null
trap '"${AS[@]}" "$PGBIN/pg_ctl" -D "$DIR/db" -m immediate stop >/dev/null; rm -rf "$DIR"' EXIT
SQL=("${AS[@]}" psql -X -q -v ON_ERROR_STOP=1 -h "$DIR" -U postgres -d postgres)

for f in tests/00_auth_local.sql migrations/*.sql; do "${SQL[@]}" -f "$f"; done
for f in tests/[1-9]*.sql; do "${SQL[@]}" -f "$f" | grep -v '^$'; done

# Concurrencia: dos altas a la vez para la última plaza; solo una puede entrar.
"${SQL[@]}" <<'SQL' >/dev/null
insert into auth.users (id) values (test.uid(201)), (test.uid(202)), (test.uid(203)), (test.uid(204));
insert into public.app_admins values (test.uid(201));
set role authenticated;
select test.login(201);
select test.put('g2', public.create_group('Grupo pequeño')::text);
select test.put('inv2', public.create_invitation(test.get('g2')::uuid, 10, 1));
reset role;
update public.private_groups set max_members = 2 where id = test.get('g2')::uuid;
SQL
join() {
  "${SQL[@]}" -c "set role authenticated; begin; select test.login($1); select public.redeem_invitation(test.get('inv2')); select pg_sleep(1); commit;" >/dev/null 2>&1
}
join 202 & P1=$!
sleep 0.3
join 203 & P2=$!
R1=0; R2=0
wait $P1 || R1=$?
wait $P2 || R2=$?
N=$("${SQL[@]}" -At -c "select count(*) from public.group_members where group_id = test.get('g2')::uuid")
if [ "$N" = 2 ] && { [ "$R1" = 0 ] && [ "$R2" != 0 ]; }; then
  echo "ok  dos altas simultáneas no superan el aforo"
else
  echo "FALLO: concurrencia (miembros=$N, salidas=$R1/$R2)"; exit 1
fi

# Ligas, a la vez: dos últimos votos (un solo avance), y dos salidas para el tercer intento (solo una).
"${SQL[@]}" <<'SQL' >/dev/null
select test.at('2027-05-01 10:00:00+02');
set role authenticated;
select test.login(501);
select test.put('l', public.create_league(test.get('g5')::uuid, 'Liga simultánea', 5, '2027-05-01', '{"garage":1}')::text);
select test.login(502); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}');
select test.login(503); select public.join_league(test.get('l')::uuid, '{peugiot-208-r4}');
select test.lap(1, 'peugiot-208-r4', 55000), test.lap(1, 'peugiot-208-r4', 55100), test.lap(1, 'peugiot-208-r4', 55200);
select test.login(502); select test.lap(1, 'peugiot-208-r4', 55000), test.lap(1, 'peugiot-208-r4', 55100);
SQL
as_user() { "${SQL[@]}" -c "set role authenticated; begin; select test.login($1); $2; select pg_sleep(0.7); commit;" >/dev/null 2>&1; }
as_user 502 "select public.league_start(test.day(1), 'peugiot-208-r4')" & P1=$!
as_user 502 "select public.league_start(test.day(1), 'peugiot-208-r4')" & P2=$!
wait $P1 || true; wait $P2 || true
N=$("${SQL[@]}" -At -c "select count(*) from public.league_attempts where user_id = test.uid(502) and day_id = test.day(1)")
[ "$N" = 3 ] && echo "ok  dos salidas simultáneas gastan un solo intento" || { echo "FALLO: salidas simultáneas ($N)"; exit 1; }
"${SQL[@]}" <<'SQL' >/dev/null
set role authenticated; select test.login(502);
select public.league_go((select id from public.league_attempts where user_id = test.uid(502) and day_id = test.day(1) and status = 'en_curso'));
select test.pass('60 seconds');
select public.league_submit((select id from public.league_attempts where user_id = test.uid(502) and day_id = test.day(1) and status = 'en_curso'), 55200, 0, test.parts3(55200), '{}', test.wear());
SQL
as_user 502 "select public.league_vote(test.day(1), true)" & P1=$!
as_user 503 "select public.league_vote(test.day(1), true)" & P2=$!
wait $P1 || true; wait $P2 || true
as_user 502 "select public.league_state(test.get('l')::uuid)" & P1=$!
as_user 503 "select public.league_vote(test.day(1), true)" & P2=$!
wait $P1 || true; wait $P2 || true
R=$("${SQL[@]}" -At -c "select string_agg(status, ',' order by n) || ' ' || (select count(*) from public.league_credits where league_id = test.get('l')::uuid) from public.league_days where league_id = test.get('l')::uuid")
[ "$R" = "cerrada,abierta,pendiente,pendiente,pendiente 4" ] && echo "ok  dos votos finales simultáneos avanzan una sola jornada y pagan una vez" || { echo "FALLO: votos simultáneos ($R)"; exit 1; }
echo "Pruebas de base de datos superadas."
