# Informe del taller — Rally Canarias

Rediseño del taller y del garaje de las ligas como nave de asistencia en 3D. La captura y el vídeo que menciona el documento no llegaron: se tomó como referencia el taller que ya había.

## Qué se ve ahora

- **Nave completa:** chapa, estructura, portón abierto al parque de asistencia con carpas y banderas, suelo pintado con reflejos, focos y fluorescentes, estanterías de ruedas, panel de herramientas, banco, carros, compresor, elevador, rótulos y dos carteles de semitua.com. El reloj de la pared marca la hora real.
- **Nombre:** se llama «Taller de Maxi» en el menú, en un rótulo luminoso colgado que se lee entero al entrar, en la caja de quien dirige y pintado en el suelo del box.
- **El coche, protagonista:** reflejos de la propia nave en pintura y cristales, sombra de las lámparas y sombra de contacto. Limpio si está sano; barro y abolladuras según los daños.
- **Mecánicos que trabajan en lo que se repara:** uno inclinado sobre el motor con el capó abierto, otros agachados en la rueda con la pistola neumática, otro lijando o amolando la chapa (con chispas) y otro tumbado bajo el coche en una camilla. El jefe de equipo sigue el trabajo desde su mesa. Sin reparación, el equipo espera junto al banco.
- **Daños:** el coche se ve limpio, con puntos pequeños solo donde hay daño. Al tocar uno, la cámara se acerca, la pieza brilla por dentro con el color de su gravedad y sale su ficha: nombre, porcentaje, efecto y minutos de reparación.
- **Cámaras:** Exterior, Delante, Detrás, Lateral e Interior. Se gira con el dedo o el ratón y se acerca con dos dedos o la rueda. No atraviesa el coche ni sale de la nave.
- **Reparación:** tiempo restante, hora a la que estará listo y avance de cada pieza.
- **Sonido:** fondo de un taller real y herramientas según lo que se repara. Se calla con el botón del altavoz y el juego recuerda la elección.

## Ficheros

| Qué | Dónde |
|---|---|
| Nave (Blender) | `tools/blender/taller.py` → `public/taller/nave.*`, `suelo`, `sala`, `utillaje`, `entorno` |
| Gestos de trabajo | `tools/blender/faenas.py`, `tools/blender/gente.py` → `public/taller/gestos.bin`, `mecanico_*`, `jefe*` |
| Sonido | `tools/sonido/taller.py` → `public/sonidos/taller.*`; `src/game/audio/workshopSound.ts` |
| Escena | `src/game/vehicles/`: `workshop.ts`, `hall.ts`, `orbit.ts`, `workshopCrew.ts`, `partsMap.ts`, `engineBay.ts`, `body/cut.ts`, `repair.ts`, `carModel.ts`, `interior.ts`, `workshopSigns.ts`; `src/game/world/workwear.ts`, `crowd.ts` |
| Interfaz | `src/pages/online/`: `CarStage.tsx`, `LeagueGarage.tsx`, `LeaguePage.tsx`; `src/components/ui.tsx` |
| Pruebas y visor | `tests/workshop.test.ts`, `tools/visor/nave/` |
| Retirado | `src/game/vehicles/workshopSet.ts`, el decorado anterior, sustituido por la nave |

## Modelos

- **Nuevos:** la nave, el vano motor con el capó que se abre en todos los coches, el mapa interior de componentes, el jefe de equipo, las herramientas, la camilla, el gato y la mesa.
- **Mejorados:** los dos mecánicos, con mono de trabajo y gorra del equipo. En todos los coches, el forro del paso de rueda estaba girado y asomaba por debajo de las ruedas, y las gotas de barro eran cuadradas.
- **Los coches no se han sustituido:** son los mismos modelos, con los mismos colores y decoraciones.

## Rendimiento

Medido con tres mecánicos trabajando:

| Calidad | Dibujos por imagen | Triángulos | Reflejo del suelo |
|---|---|---|---|
| Alta | 201, más 112 del reflejo | 299.000 + 236.000 | en cada imagen |
| Media | 201, más 112 del reflejo | 299.000 + 236.000 | una imagen sí y otra no; sombra unas 12 veces por segundo |
| Baja | 108 | 226.000 | sin segunda pasada |

- La luz de la nave va calculada de antemano: el juego solo calcula una lámpara.
- La descarga es de 1,8 MB (2,4 MB en calidad alta), más 0,55 MB de sonido. No se incluye en la instalación: solo la baja quien entra en el garaje o el taller de una liga, y queda guardada.
- La escena se detiene cuando no está a la vista.

## Lo que sigue igual

- Base de datos, minutos de reparación, créditos, mejoras y premios: este rediseño no toca el servidor.
- El reloj es el del servidor. La reparación sigue con la web cerrada.
- El avance por pieza se calcula con los minutos que da el servidor; no es un dato nuevo.

## Pruebas

- Tipos y estilo del código: sin avisos.
- 973 pruebas unitarias pasadas, con las nuevas de cámara, puestos de trabajo, ficheros de la nave y sonido.
- Liga completa en navegador contra una base de datos local: gestión (garaje, taller, reparación, premios), invitación por enlace, revisión y carrera. 51 comprobaciones, sin errores de consola.
- Resto del juego en navegador: móvil, botones, escritorio, subida y actualización. 43 comprobaciones, todas pasadas. La parte de escritorio agotó primero su límite de tiempo; repetida entera con más margen, pasó.
- Publicado. En el servidor real solo se ha comprobado que los ficheros se sirven bien; no se ha jugado una liga allí.

## Pendiente

- **Probar en un móvil Android de verdad.** Aquí solo hay un navegador sin tarjeta gráfica: se puede medir cuánto dibuja, no los fotogramas por segundo.
- **Oír el sonido.** Se ha revisado en gráficas y niveles, no de oído.
- El desmontaje no se anima: al empezar y al terminar hay un fundido y el coche aparece ya desmontado o listo.
- Cada trabajo es un gesto en bucle. No hay gente andando por la nave ni cambios de herramienta.
- Las caras y la ropa son las de la biblioteca libre que ya usa el público; de muy cerca se nota.
