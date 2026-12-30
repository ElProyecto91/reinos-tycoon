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
npm run test:tramos # el piloto automático termina los 30 tramos (unos 16 min; en tres procesos con PARTE=0/3, 1/3 y 2/3, unos 6)
npm run e2e        # prueba de humo en Chromium (requiere build y Playwright con Chromium)
npm run test:db    # seguridad de la base de datos (requiere PostgreSQL 15+ instalado)
```

Requiere Node 22.

## Estado por fases

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Proyecto, PWA, interfaz, motor 3D, coche, tramo, controles, cronómetro | Hecha |
| 2 | Superficies y neumáticos, copiloto, penalizaciones, resultados, guardado local, fantasma | Hecha |
| 3 | Supabase, acceso privado, invitaciones, salas | Base de datos escrita y probada en local. **Falta** crear el proyecto y las pantallas |
| 4 | Campeonatos, clasificaciones online, récords compartidos | Igual: lógica en SQL probada. **Falta** la interfaz y la sincronización |
| 5 | Más tramos, más personalización | 30 tramos de 10 rallies y 7 coches con garaje |
| 6 | Visor de repeticiones, optimización en móviles reales, auditoría | Pendiente (ya se graban las trayectorias) |

Todavía **no hay** login, sala privada, campeonatos ni clasificación entre jugadores: los tiempos viven en cada dispositivo.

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

Mantener el freno con el coche parado mete la marcha atrás.

## Arquitectura

```
src/
  app/ pages/ components/ stores/   Interfaz (React + Zustand + Tailwind)
  data/                             Coches y tramos (solo datos)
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
- **Gráficos:** materiales PBR escaneados, cielo fotográfico, sombras, reflejos y etalonaje propio. El decorado va instanciado y se oculta por sectores; terreno, pinos y laureles tienen nivel de detalle lejano.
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

## Base de datos (todavía no conectada al juego)

`supabase/migrations/` contiene el esquema, las políticas RLS y las funciones. El juego aún no llama a ninguna.

- El cliente solo lee lo de su grupo. Tiempos, altas y resultados se escriben mediante funciones.
- En campeonato, `start_attempt` **gasta el intento al salir** (así no se puede repetir hasta que salga bueno). Para salir hace falta conexión; el envío admite hasta 24 h de retraso tras el cierre.
- El servidor rechaza tiempos imposibles, recorridos incompletos y tiempos mayores que el reloj transcurrido.
- Solo quien esté en `app_admins` puede crear grupos. Hay que añadir esa fila a mano una vez.
- Pendiente: pantallas, inicio de sesión, cola de sincronización y decidir cómo se registran las cuentas (correo y contraseña es lo más simple en el plan gratuito).

## Lo que este juego no garantiza

- **Geografía:** las carreteras, el relieve y las casas salen de datos abiertos reales, pero **no es una reproducción oficial**. Salidas y metas son aproximadas. En los tramos marcados `carretera` la vía está contrastada con los cortes de tráfico publicados; en los marcados `pueblos` se ha deducido de las localidades y la longitud anunciadas; Las Palmas (`libre`) es un trazado propio. Los dos de Lanzarote son más cortos que los oficiales. El ancho, los muros y los guardarraíles son verosímiles, no medidos.
- **Calendario:** hay entre 2 y 10 tramos por rally, no todos. La Gomera, El Hierro y Fuerteventura no tienen prueba en el calendario de 2026 consultado.
- **Antitrampas:** la simulación corre en el dispositivo del jugador. Las comprobaciones detectan errores y trampas burdas, no a alguien que modifique el código.
- **Rendimiento:** probado en Chromium de escritorio con emulación de móvil y gráficos por software. **No se ha medido en un teléfono real**, ni en Firefox ni en Edge.

## Publicar (Cloudflare Pages, gratis)

Hace falta tu cuenta; no se puede hacer desde el código.

1. En el panel de Cloudflare: Workers & Pages → crear → Pages → conectar este repositorio.
2. Comando de compilación `npm run build`, carpeta de salida `dist`, variable `NODE_VERSION=22`.
3. Elegir como rama de producción la que quieras publicar.

La URL resultante es pública para quien la conozca. El acceso por invitación llega con la fase 3 (o antes, con Cloudflare Access, que tiene un plan gratuito para grupos pequeños; comprobar sus condiciones antes de usarlo).

Cuotas consultadas el 30-12-2026 (pueden cambiar): Pages Free, 500 compilaciones al mes y 25 MiB por archivo. Supabase Free, 2 proyectos activos, 500 MB de base de datos y pausa tras 7 días sin actividad.

## Licencias

Ver `THIRD_PARTY_LICENSES.md`.
