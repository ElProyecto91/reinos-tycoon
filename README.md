# Rally Canarias

Videojuego de rally 3D para navegador (PC y Android), instalable como PWA y jugable sin conexión. Coste obligatorio: 0 €.

> Este repositorio contenía **Reinos Tycoon**. Se ha sustituido en esta rama; el proyecto anterior sigue completo en el historial de git (último commit: `e26eaa1`).

## Ponerlo en marcha

```bash
npm ci
npm run dev        # desarrollo
npm run build      # producción en dist/
npm run preview    # servir dist/
npm run check      # tipos + lint + pruebas + build
npm run test:tramos # el piloto automático termina los 61 tramos (en tres procesos con PARTE=0/3, 1/3 y 2/3)
npm run e2e        # prueba de humo en Chromium (requiere build y Playwright); por partes con PARTE=movil, escritorio, subida, mandos y version
npm run test:db    # seguridad de la base de datos (requiere PostgreSQL 15+ instalado)
```

Requiere Node 22.

## Estado por fases

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Proyecto, PWA, interfaz, motor 3D, coche, tramo, controles, cronómetro | Hecha |
| 2 | Superficies y neumáticos, copiloto, penalizaciones, resultados, guardado local, fantasma, daños mecánicos | Hecha |
| 3 | Supabase, acceso privado, invitaciones, salas | Hecha |
| 4 | Campeonatos, clasificaciones online, récords compartidos | Hecha, con fantasmas de rivales, sectores, duelos, charla, estadísticas, asistencia y podio |
| 5 | Más tramos, más personalización | 61 tramos de 13 rallies en las siete islas y 16 coches con garaje |
| 6 | Visor de repeticiones | Hecho |
| 7 | Medir y optimizar en móviles reales | Pendiente: hace falta un teléfono |

Sin cuenta se juega a todo y los tiempos quedan en el dispositivo. Con cuenta, los tiempos nuevos se comparten con la sala; los anteriores a iniciar sesión no se suben.

## Cómo se juega

| Acción | Teclado | Mando | Táctil |
|---|---|---|---|
| Acelerar / frenar | W S o ↑ ↓ | gatillos | pedal derecho / izquierdo |
| Girar | A D o ← → | stick izquierdo | ◀ ▶ |
| Freno de mano | Espacio | A | palanca |
| Marchas (manual) | Q / E | LB / RB | − / + |
| Volver a la carretera (+10 s) | T | X | menú de pausa |
| Reiniciar tramo | R | Select | menú de pausa |
| Cámara | C | Y | ajustes |
| Pausa | Esc o P | Start | ❚❚ |

Las teclas y los botones del mando se cambian en Ajustes, en «Teclas, mando y volante»; ahí también se asignan un volante y sus pedales. En la repetición, Pausa y Cámara funcionan igual. Mantener el freno con el coche parado mete la marcha atrás.

**Coches equilibrados.** Con el mismo conductor (el piloto automático) y sin ayudas, entre el más rápido y el más lento de los 16 hay unas décimas por tramo corto, en seco y en mojado; lo comprueba `tests/balance.test.ts`.

**Daños mecánicos** (no, leves o reales). Los golpes, el calor y el uso gastan diez piezas, y cada una empeora la conducción a su manera. En los campeonatos los fija quien lo crea, pasan de un tramo al siguiente y se reparan en el parque de asistencia, con 20 minutos por tramo.

**Choques.** Riscos, peñascos, bancales, muros de La Geria, casas, troncos, postes y patas de las vallas paran el coche, cada uno con la forma que se ve. Señales de curva, hitos, pancartas y banderas caen al golpearlas y ahí se quedan, sin frenarlo. Las matas y el público no chocan.

**Cámaras.** Cercana, media, lejana, capó, interior, parachoques y rueda. Hay tres habitáculos según la época del coche (moderno, de serie y clásico); desde dentro, su pantalla o sus esferas marcan las vueltas, la velocidad, la marcha y los kilómetros reales.

**Conducción.** Las ruedas agarran de lado un 40 % más que las de verdad, para que el coche gire con facilidad en una pantalla; la aceleración y la frenada son las reales. Con botones o teclas, el freno afloja al girar (a fondo bloquea las ruedas y el coche sigue recto) y el gas sube a fondo en un cuarto de segundo en recta y en medio girando. Al soltar el volante, las ruedas delanteras se alinean solas con la marcha y el coche se endereza, también sin ayudas. Mandos con recorrido y pedales deciden el freno y el gas por su cuenta.

**Velocidad.** Al correr, la cámara baja y abre el objetivo, los bordes se barren (calidad alta), el polvo y los hitos pasan rápido y cada árbol, poste o muro corta el aire por su lado. Está ajustado a las velocidades reales de los tramos canarios: a 60 km/h ya va por la mitad y a 120 casi entero. No cambia la física ni los tiempos. Se quita en Ajustes.

**Daños en directo.** Una silueta del coche muestra las diez piezas mientras se corre. En las ligas se puede elegir que un accidente fuerte o una avería obliguen a abandonar.

**Ligas.** Un tramo corto distinto cada día, tres intentos por piloto, taller en tiempo real, premios, mejoras y votación para adelantar la jornada. Reglas, límites y pruebas en [docs/ligas.md](docs/ligas.md).

**Portada.** Enseña el coche marcado como favorito en el garaje o, si no hay, el último elegido o usado en un campeonato.

**Repetición.** Al acabar, «Ver repetición» reproduce la carrera con cámaras de televisión, helicóptero o coche. En una sala se guarda la mejor de cada piloto en cada prueba, que sirve para verla o para correr contra su fantasma.

**Salida.** La primera de cada sesión enseña a la tripulación entrar al coche, cerrar la puerta, ponerse casco y cinturón y repasar las notas. Se salta con cualquier tecla o toque y se quita en Ajustes.

**Versiones nuevas.** Se instalan solas al abrir el juego o al volver a él desde segundo plano, nunca en mitad de una carrera ni mientras se escribe.

**Idioma.** Español. En Ajustes se puede pasar a inglés: textos, fechas, notas y voz del copiloto y avisos. El público y los carteles siguen en español, porque estamos en Canarias.

## Arquitectura

```
src/
  app/ pages/ components/ stores/   Interfaz (React + Zustand + Tailwind)
  data/                             Coches y tramos (solo datos)
  i18n/                             Traducción: tr`…` y el diccionario inglés
  game/
    engine/     bucle, reglas de carrera, simulación sin gráficos, calidad
    stages/     trazado, terreno, decorado y su dibujo
    physics/    superficies y neumáticos
    vehicles/   dinámica del coche y modelo 3D
    cameras/ controls/ audio/ copiloto/ replay/
  systems/      guardado local y comprobaciones antitrampas
tests/          Vitest (geometría, físicas, carrera) y e2e/ (navegador)
```

El motor no depende de React. `Simulation` corre sin gráficos, así que las pruebas conducen el tramo real con un piloto automático.

- **Física:** cuerpo rígido de Rapier a 120 Hz, suspensión por rayos y neumático propio (curva de deriva y círculo de fricción). Es *simcade*: lleva una ayuda suave de estabilidad.
- **Cronómetro:** cuenta pasos de física; no depende de los FPS y se detiene en pausa.
- **Meta:** el tiempo solo se para al cruzar por debajo del arco. Por fuera sigue corriendo hasta que se da la vuelta o se vuelve a la pista con 10 s de penalización; los postes son sólidos.
- **Logros:** 16, guardados en el dispositivo (`src/systems/progress/achievements.ts`). Siete desbloquean decoraciones o detalles del coche; ninguno da ventaja. Los campeonatos ganados los anota el servidor.
- **Textos:** se escriben en español dentro de ``tr`…` ``; el propio texto es la clave en `src/i18n/en.ts`. `tests/i18n.test.ts` falla si falta o sobra una traducción, y `PARTE=idioma` de `tests/e2e/liga.mjs` recorre todas las pantallas en inglés. La voz del copiloto se graba con `tools/sonido/voz.py` («davefx», CC0, y «bryce», dominio público).
- **Botones táctiles:** en Ajustes se cambian de tamaño y de lado, y se arrastran a donde llegue el pulgar, por separado en horizontal y en vertical.
- **Público:** 26 personas distintas (7 en calidad baja y 18 en media) animadas en la tarjeta gráfica: siguen el coche con la mirada, parpadean, sonríen, gritan, aplauden, graban con el móvil u ondean la bandera. Entre ellas hay comisarios, prensa, foto, asistencia sanitaria y jefes de equipo con auriculares; algunos aficionados llevan mochila. Cada persona tiene su voz y sus frases. Gritan frases canarias según lo que pase y llaman al piloto por el nombre de «Ajustes». Hay 320 nombres grabados y cada jugador solo descarga el suyo; los demás los dice la voz del dispositivo. Para añadir uno: `python tools/sonido/publico.py VOCES nombres "Nombre"` y después `… indice`.
- **Hora y tiempo:** día, amanecer, nublado, niebla (en bancos: no se ve más allá de unos 150 m), atardecer o noche con faros y ventanas encendidas, en seco o con lluvia. La hora solo cambia la luz: récords y agarre son los mismos.
- **Gráficos:** materiales PBR escaneados, cielo fotográfico, sombras, reflejos y etalonaje propio. El decorado va instanciado y se oculta por sectores.
- **Blender, solo al preparar los recursos (`tools/blender/`, con el módulo `bpy`):** `arboles.py` fotografía plantas escaneadas desde ocho ángulos con su relieve y `laminas.py` las reduce; `riscos.py` simplifica rocas escaneadas (después hay que ejecutar `node scripts/rocas.mjs`, que saca de ellas su superficie de choque); `canarias.py` modela la flora de las islas (palmera, cardón, tabaiba, tunera, drago, platanera, pino canario, laurel…); `fachadas.py`, las fachadas; `habitaculo.py` y `salpicaderos.py`, los tres interiores de los coches y su tripulación (cuerpo de Microsoft Rocketbox, vestido por código); `sombras.py`, la sombra propia de cada carrocería (parte de `coches.ts`); `gente.py`, el público (Microsoft Rocketbox) y sus gestos. El juego nunca ejecuta Blender: solo carga el resultado. Los cielos y el desgaste del asfalto salen de `tools/texturas/`.
- **Plan visual y cómo revisar recursos:** [docs/produccion-visual.md](docs/produccion-visual.md).
- **Coches:** carrocerías propias modeladas por código a partir de las medidas de los coches reales (`src/game/vehicles/body/`), con el nombre alterado y sin logotipos.

### Tramos

`src/data/stages/tramos.json` describe cada tramo: puntos de paso, longitud y ambiente. `scripts/geo/build.py` busca la carretera real que los une y genera `public/stages/<id>/` (trazado, relieve, casas, vegetación e imagen de satélite):

```bash
python3 -m venv .venv && .venv/bin/pip install numpy scipy pillow rasterio shapely pyarrow
.venv/bin/python scripts/geo/build.py /tmp/geo [id…]   # descarga datos abiertos la primera vez
```

Después hay que copiar id, nombre, longitud y parciales en `supabase/migrations/20261230000300_catalogo.sql`; `tests/catalog.test.ts` avisa si no coinciden. Las pruebas de geometría se aplican solas a todos los tramos.

La instalación solo precarga Valleseco – Artenara. El resto se guarda al correrlo o con «Guardar rally sin conexión».

### Modo demostración

`#carrera/valleseco-artenara?demo&skip=1500` conduce solo desde el metro 1500. Sus tiempos no se guardan.

## Cuentas y campeonatos (Supabase)

`supabase/migrations/` contiene el esquema, las políticas RLS y las funciones; `supabase/functions/cuentas`, las altas; `supabase/functions/avisos`, las notificaciones de las ligas. El juego los usa desde `src/systems/online/`, y las pantallas están en `src/pages/online/`.

- **Sin correo ni contraseña.** Cualquiera crea una liga con su nombre de piloto e invita con un enlace (aleatorio, 50 usos y 30 días). La función `cuentas` crea la cuenta y devuelve un pase de un solo uso que el navegador cambia por su sesión. Supabase exige un identificador con forma de correo; se genera uno interno que no existe.
- **Nadie ve una liga sin su enlace**, pero crear ligas está abierto a quien conozca la dirección del juego: hay un tope diario de altas sin invitación, diez por origen y 200 en total, y de cinco ligas en juego por persona.
- **Otro dispositivo o datos borrados:** cada piloto crea en «Mi cuenta» su enlace personal (30 días, un uso). Si no lo tiene, quien administra todas sus ligas puede darle uno desde «Pilotos» (24 h, un uso) y queda anunciado en la charla.
- **Panel de administración** (`#admin`, y en el menú principal): quién está en línea y qué corre, tiempo y carreras de cada piloto, últimos resultados y salas. Solo lo ve quien haya usado un código de dueño, y el servidor lo comprueba en cada consulta. Cada cuenta avisa una vez por minuto mientras tiene el juego a la vista; se guarda el último aviso y un total por día, que se borra a los 90 días. No se guardan lugar ni dispositivo, y de la IP solo un resumen irreconocible de quien crea cuenta sin invitación, con una sal que cambia cada día, y se dice antes de crear la cuenta. Quien juega sin cuenta no aparece.
- El cliente solo lee lo de su sala. Tiempos, altas y resultados se escriben mediante funciones.
- En campeonato, `start_attempt` concede el intento con conexión y el juego lo da por gastado al tomar la salida. Después se puede correr sin red: el tiempo queda en cola y se admite hasta 24 h tras el cierre.
- El servidor rechaza tiempos imposibles, recorridos incompletos y tiempos mayores que el reloj transcurrido. Si el envío llega más de 15 minutos después de lo que duró la carrera, queda en revisión.
- La dirección y la clave publicable van en `client.ts` porque son públicas por diseño; se cambian con `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY`. La clave secreta solo existe dentro de Supabase.

### Montarlo en otro proyecto de Supabase

1. Aplicar las migraciones en orden y desplegar `cuentas` y `avisos` sin verificación de JWT (en la primera la autorización es el código; la segunda no acepta contenido de nadie).
2. En el editor SQL, crear un código de dueño, que abre el panel de administración y permite crear salas sin liga para campeonatos:
   `insert into app.founder_codes values (app.hash('UN-CODIGO-LARGO-Y-ALEATORIO'), now() + interval '3 days');`
3. Abrir `https://TU-DIRECCION/#invitacion/UN-CODIGO-LARGO-Y-ALEATORIO` y poner el nombre. Si ya hay una cuenta en ese dispositivo, pasa a ser de dueño.
4. Recomendable: desactivar en Authentication las altas públicas. No hacen falta y sin invitación no dan acceso a nada.

En el proyecto actual las migraciones se aplicaron repartidas de otra forma, aunque el resultado es idéntico. Antes de usar `supabase db push` hay que poner al día su historial con `supabase migration repair`.

`tests/e2e/online.mjs` recorre todo contra un proyecto real (instrucciones en el propio archivo).

## Lo que este juego no garantiza

- **Geografía:** las carreteras, el relieve y las casas salen de datos abiertos reales, pero **no es una reproducción oficial**. Salidas y metas son aproximadas. En los tramos marcados `carretera` la vía está contrastada con los cortes de tráfico publicados; en los marcados `pueblos` se ha deducido de las localidades y la longitud anunciadas; Las Palmas (`libre`) es un trazado propio. Los dos de Lanzarote son más cortos que los oficiales. El ancho, los muros y los guardarraíles son verosímiles, no medidos.
- **Calendario:** hay entre 2 y 10 tramos por rally, no todos. La Gomera, El Hierro y Fuerteventura no tienen prueba en el calendario de 2026 consultado.
- **Antitrampas:** la simulación corre en el dispositivo del jugador. En las ligas, volver a correr cada vuelta con sus mandos delata los tiempos inventados y los coches retocados; no a un programa que conduzca solo.
- **Rendimiento:** probado en Chromium de escritorio con emulación de móvil y gráficos por software. **No se ha medido en un teléfono real**, ni en Firefox ni en Edge.

## Publicar (Cloudflare Pages, gratis)

Hace falta tu cuenta; no se puede hacer desde el código.

1. En el panel de Cloudflare: Workers & Pages → crear → Pages → conectar este repositorio.
2. Comando de compilación `npm run build`, carpeta de salida `dist`, variable `NODE_VERSION=22`.
3. Elegir como rama de producción la que quieras publicar.

La URL resultante es pública para quien la conozca. Lo privado son las salas, los tiempos y los campeonatos. `vercel.json` permite publicarlo también en Vercel (plan Hobby, solo para uso no comercial).

Cuotas consultadas el 30-12-2026 (pueden cambiar): Pages Free, 500 compilaciones al mes y 25 MiB por archivo. Supabase Free, 2 proyectos activos, 500 MB de base de datos y pausa tras 7 días sin actividad.

## Licencias

Ver `THIRD_PARTY_LICENSES.md`.
