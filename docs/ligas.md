# Ligas: plan, reglas y límites

## Auditoría previa

Ya había salas privadas, campeonatos por tramos con intentos, daños de cuatro piezas, asistencia, fantasmas y podio. Todo eso sigue igual. Faltaba el formato diario: tramos cortos, calendario automático, taller en tiempo real, créditos, mejoras y votación. Las ligas son un modo aparte (`league_*` en la base de datos) que comparte coches, físicas, pantalla de carrera y cola de envío.

| Fase | Qué | Dónde |
| --- | --- | --- |
| 1 | Tramos de 720 a 1.400 m recortados de los existentes; el piloto automático tarda de 49 a 52 s | `scripts/sprints.mjs`, `src/game/stages/cut.ts` |
| 2 | Diez piezas con daño y ocho mejoras que cambian la física | `src/game/vehicles/damage.ts`, `src/data/cars/upgrades.ts` |
| 3 | Esquema, permisos y funciones | `supabase/migrations/202612310002*` a `…0004*` |
| 4 | Panel, garaje 3D, taller, premios, calendario y votación | `src/pages/online/League*.tsx` |
| 5 | Juego limpio, premios para todos, objetivos diarios y comprobación de tiempos | `supabase/migrations/202612310011*` a `…0014*`, `src/systems/anti-cheat/recheck.ts` |

Hay 97 tramos cortos, recortados de los 61 largos, y 16 coches.

## Reglas

- **Día.** De medianoche a medianoche en `Europe/Madrid` (en Canarias, de 23:00 a 23:00), con sus cambios de hora. Si alguien salió en los últimos 15 minutos, el cierre lo espera hasta 5.
- **Intentos.** Tres por persona y día, con el mismo coche y el mismo estado de partida. Cuenta el mejor. Recargar en carrera gasta el intento. Una interrupción del propio dispositivo, como una llamada, se perdona una vez; la segunda, o pausar a mano, deja el tiempo en revisión. Uno a medias espera su tiempo hasta el cierre, por si se corrió sin cobertura; su piloto puede darlo por perdido antes.
- **Salida real.** Al dar la salida, el juego se lo dice al servidor. Un tiempo sin esa señal, o que llega más de un cuarto de hora después de lo que se tardó en correr, queda en revisión: así repetir un intento a escondidas no sale gratis. Si se corre sin cobertura también pasa; basta con que quien administra lo apruebe.
- **En revisión.** Un tiempo dudoso no puntúa ni cobra hasta que quien administra lo da por válido. Mientras, cuenta el mejor tiempo limpio de esa persona. Se puede decidir hasta 7 días después de cerrar la jornada: se rehacen puestos y puntos, y el saldo se corrige con un movimiento a la vista de cada persona afectada. Los daños ya aplicados no cambian.
- **Sin ayudas.** Todos corren sin control de tracción, antibloqueo, estabilidad ni contravolante asistido, tengan lo que tengan en sus ajustes; en los campeonatos, igual. El cambio automático sigue siendo una elección. Los coches de tracción trasera hacen trompos con facilidad, sobre todo en mojado y con botones, y se avisa al elegirlos. Quedan tres redes de seguridad iguales para todos, que no se pueden quitar: un tope al patinamiento y al bloqueo de las ruedas, un enderezado suave cuando el coche se inclina y un empujón para salir de un atasco por debajo de 15 km/h. Se aplica en el dispositivo; la comprobación de tiempos delata a quien corra con ayudas.
- **Daños.** Al acabar los tres intentos, o al cerrar el día, se aplican solo los de la mejor vuelta. Sin vuelta válida quedan los del último abandono; si tampoco hubo abandono, no hay daños.
- **Abandono.** Lo elige quien crea la liga: nunca, solo si algo se rompe del todo, o con daños críticos. Se mira en motor, transmisión, suspensión, dirección y radiador, y también en la fuerza del golpe: un choque de unos 70 o 45 km/h para el coche él solo. El intento queda gastado y sin tiempo. Sus daños solo pasan al coche si ese día no se termina ninguna vuelta válida. Un coche que ya pasa del límite no toma la salida hasta repararse.
- **Taller.** Gratis y en tiempo real: hasta 30 %, 5 min; hasta 50 %, 15; hasta 62 %, 30; hasta 75 %, 45; más, 60. Varias piezas van en paralelo y manda la más lenta. El coche no corre mientras tanto.
- **Premios.** Cobran más los diez primeros y todos los demás se llevan 75 créditos, más 25 por completar tres intentos con tiempo. Las ligas creadas antes conservan los suyos: cinco puestos y nada para el resto.
- **Objetivos.** Tres al día que no dependen del puesto, a 20 créditos cada uno: vuelta limpia, coche entero y quedar más cerca del líder que la última vez. Los decide el servidor.
- **Empates.** A igualdad desempatan el segundo y el tercer intento. Si sigue el empate, se suman los premios de los puestos ocupados y se reparten a partes iguales, sin decimales.
- **Mejoras.** Tres niveles de 100, 250 y 500 créditos. Cada coche admite dos niveles al empezar y uno más cada dos jornadas, hasta diez, sea cual sea el saldo. Todas las mejoras juntas ganan alrededor del 1,6 % del tiempo: unas 0,75 s por tramo.
- **Votación.** Se abre cuando todos los participantes del día han gastado sus intentos. Un voto por persona, que se puede cambiar. Según lo que eligiera quien creó la liga, hace falta unanimidad (lo de serie) o mayoría. Por mayoría se puede adelantar aunque alguien no haya corrido, que pierde ese día; por eso no antes del mediodía de Madrid ni con nadie en el tramo. La jornada siguiente se abre antes, pero conserva su fecha de cierre: adelantar nunca le quita tiempo a nadie.
- **Repetición conjunta.** Quien ha gastado sus intentos ve a todos los participantes corriendo a la vez, con el mejor recorrido de cada uno; con la jornada cerrada, cualquiera de la sala. Quien acaba pronto podría enseñársela a otra persona que aún no ha corrido.
- **Aviso.** Cuando el último participante gasta su último intento, el móvil o el ordenador de quien lo haya pedido recibe una notificación, aunque el juego esté cerrado; al tocarla se abre la repetición conjunta. Cada persona lo activa en «Hoy» en cada dispositivo. En iPhone hace falta tener el juego instalado en la pantalla de inicio. Si la jornada cierra con intentos sin gastar, no hay aviso.
- **Inactivos.** Los marca quien administra y vale desde la jornada siguiente, así que no sirve para fabricar una unanimidad.

Premios, puntos, minutos, topes, coches por piloto, daños, abandono y lluvia se eligen al crear la liga y no cambian después.

## Cómo se protege

- Se crea con un nombre y se invita con un enlace, sin correo: `new_league` hace la liga y su grupo, con quien la crea como administrador (`20261231000500_ligas_con_enlace.sql`).
- Las tablas solo se leen, y solo desde la sala; el garaje y el saldo, solo los propios. Todo cambio pasa por una función que comprueba quién llama.
- El aviso se apunta en la base de datos en la misma operación que gasta el intento (`20261231000900_avisos.sql`) y `pg_net` despierta a la función `avisos`, que lo cifra para cada navegador con los estándares de Web Push. No usa ningún servicio de pago. Las claves las crea la función la primera vez y solo ella las lee.
- Cada función bloquea la fila de la liga: dos peticiones a la vez se atienden una detrás de otra.
- No hay tareas programadas. `app.league_tick` pone la liga al día en cada consulta, con el reloj del servidor. Un taller que acabó o un día que cerró con el juego cerrado quedan registrados a su hora.
- El saldo es la suma de los movimientos, y una clave única impide pagar o cobrar dos veces.

**Lo que no se puede garantizar.** La carrera se simula en el dispositivo. El servidor comprueba que los parciales cuadren, que haya pasado el tiempo real necesario, que no se supere la punta del coche y que nada salga reparado del tramo y que nadie llegue a meta con daños que obligaban a abandonar; lo raro queda «en revisión», sin puntuar, para quien administra. Además, cada vuelta guarda los mandos paso a paso y el dispositivo de quien mira la clasificación puede volver a correrla y comparar. Eso delata un tiempo inventado o un coche retocado, pero solo avisa: decide quien administra. Un programa que conduzca solo deja una grabación verdadera y no se detecta. No es una protección antitrampas completa.

## Cuotas gratuitas

Una liga de 50 personas y 60 días guarda como mucho 9.000 intentos de alrededor de 1 KB. El panel pregunta cada 20 segundos, mientras está a la vista, por un resumen de 32 bytes y solo descarga si algo ha cambiado. Supabase Free pausa el proyecto tras 7 días sin actividad; con una liga en marcha no debería ocurrir.

## Pruebas

- `npm run test:db`: reglas, permisos, reloj adelantado, cambio de hora y peticiones simultáneas (`supabase/tests/40_ligas.sql`, `60_avisos.sql`, `70_juego_limpio.sql`, `80_premios.sql`, `90_comprobar.sql` y `run.sh`).
- `npm test`: daños, mejoras medidas en la simulación, cifras del garaje y coincidencia entre el juego y la base de datos.
- `tests/e2e/liga.mjs`: la aplicación entera en el navegador contra PostgreSQL y PostgREST locales con las migraciones reales. La cabecera explica cómo lanzarla. Las partes principales se lanzan solas en GitHub con cada cambio.
