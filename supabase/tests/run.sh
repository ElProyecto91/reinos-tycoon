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
echo "Pruebas de base de datos superadas."
