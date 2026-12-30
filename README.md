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
| 5 | Más tramos (1 de 10), más personalización | Parcial: 4 coches y garaje hechos; faltan 9 tramos |
| 6 | Visor de repeticiones, optimización en móviles reales, auditoría | Pendiente (ya se graban las trayectorias) |

Todavía **no hay** login, sala privada, campeonatos ni clasificación entre jugadores: los tiempos viven en cada dispositivo.

## Cómo se juega

| Acción | Teclado | Mando | Táctil |
|---|---|---|---|
| Acelerar / frenar | W S o ↑ ↓ | gatillos | GAS / FRENO |
| Girar | A D o ← → | stick izquierdo | ◀ ▶ |
| Freno de mano | Espacio | A | MANO |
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
- **Gráficos:** todo generado por código. El decorado va instanciado y se oculta por sectores según la distancia. No hay niveles de detalle por modelo.

### Añadir un tramo

Crear `src/data/stages/<id>.ts` con la lista de rectas y curvas y enlazarlo en `src/data/stages/index.ts`. Las pruebas de geometría se aplican solas a todos los tramos.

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

- **Geografía:** los trazados son originales, inspirados en la zona. No reproducen los tramos oficiales del Rally Islas Canarias.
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
