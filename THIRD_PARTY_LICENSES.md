# Licencias de terceros

Todo es gratuito. No hay modelos de coches ni logotipos descargados: las carrocerías se generan por código en este repositorio. El logo lo aporta quien dirige el proyecto.

## Datos geográficos

| Datos | Uso | Licencia y atribución |
|---|---|---|
| Overture Maps (carreteras y edificios) | `public/stages/*/tramo.json`, `src/data/stages/trazados.json` | ODbL 1.0. © OpenStreetMap contributors, Overture Maps Foundation. **Esos archivos son una base de datos derivada y se distribuyen también bajo ODbL.** |
| Copernicus DEM GLO-30 | `relieve.bin`, `public/stages/islas/*.bin` | Uso libre con aviso: © DLR e.V. 2010-2014 y © Airbus Defence and Space GmbH 2014-2018, proporcionado en el marco de COPERNICUS por la Unión Europea y la ESA; todos los derechos reservados |
| Copernicus Sentinel-2 | `satelite.jpg`, `vegetacion.bin`, `public/stages/islas/*.jpg` | Uso libre con aviso: contiene datos Copernicus Sentinel modificados (2026) |
| Natural Earth 1:10m, del paquete world-atlas 2.0.2 (ISC, © Michael Bostock) | `tools/logo/costa.json`, silueta de las islas del logo | Dominio público |

## Materiales, plantas y cielos

Poly Haven (https://polyhaven.com), CC0 1.0:

- **Reducidos y combinados en `public/materiales/`:** tarred_gravel, asphalt_04, rock_face_03, rocks_ground_02, forrest_ground_01, brown_mud_rocks_01, rock_wall_13, clay_roof_tiles_02, sunflowers_puresky, overcast_soil_puresky, belfast_sunset_puresky, qwantani_moonrise_puresky.
- **Plantas escaneadas, fotografiadas con Blender en `public/plantas/`:** pine_tree_01, island_tree_02, tree_small_02, searsia_burchellii, searsia_lucida, wild_rooibos_bush, leipoldtia_schultzei, othonna_cerarioides, grass_medium_01, grass_medium_02. Los cardones y la palmera canaria son modelos propios (`tools/blender/canarias.py`).
- **Roca escaneada, simplificada con Blender (`risco_*`, `pena_*`):** namaqualand_cliff_01, namaqualand_cliff_02, namaqualand_boulder_02, namaqualand_boulder_03, mountainside, boulder_01, rock_07. Las columnas de basalto son un modelo propio (`tools/blender/riscos.py`).
- **Fachadas modeladas en Blender (`fachada*`), con revoco y madera de** white_plaster_02 y brown_planks_03.
- **Nave del taller, montada, simplificada y horneada con Blender (`tools/blender/taller.py` → `public/taller/`):** modelos adjustable_wrench, bench_vice_01, cardboard_box_01, clipboard, combination_wrench, covered_car, cross_pein_hammer, drill_press_01, hand_truck, industrial_storage_cart, korean_fire_extinguisher_01, lubricant_spray, metal_jerrycan, metal_stool_02, metal_tool_chest, metal_toolbox, metal_trash_can, oil_tin, old_military_compressor, pipe_wrench, plastic_broom, plastic_crate_02, plastic_jerrycan, pliers, portable_welding_cart, power_box_01, ratchet_wrench, screwdriver, small_lpg_tank, spray_paint_bottles, steel_frame_shelves_03, tongue_groove_pliers, tool_cart, wall_clock, wooden_ladder_02; texturas box_profile_metal_sheet, concrete_floor_02, garage_floor, painted_concrete_02; cielo goegap. El resto (estructura, estanterías de ruedas, elevador, carteles, panel) es modelo propio.

## Personas

Público y comisarios: Microsoft Rocketbox Avatar Library (https://github.com/microsoft/Microsoft-Rocketbox), modelos y animaciones, reducidos con `tools/blender/gente.py` → `public/gente/` y `public/taller/`. Licencia MIT:

> Copyright (c) 2020 Microsoft
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## Sonido y voz

Grabaciones de Freesound (https://freesound.org), todas CC0 1.0, cortadas y preparadas con `tools/sonido/motor.py` → `public/sonidos/`:

| Id | Autor | Uso |
|---|---|---|
| 814880 | monte32 | Escape a fondo, turbo y atmosférico (salidas de la Noosa Hill Climb) |
| 669622 | TheLittleCrow | Bloque de los coches turbo (Mini Cooper S, micrófono de contacto) |
| 141240 | lovretta | Bloque de los atmosféricos y retención (Renault 19) |
| 273334 | ulose2piranha | Ralentí de los coches turbo (Subaru Impreza WRX) |
| 141459 | escortmarius | Ralentí de los atmosféricos (Ford Escort Mk3) |
| 675723 | craigsmith | Petardazos de escape |
| 71739 | audible-edge | Derrape sobre asfalto |
| 521272 | leo153 | Rodar sobre grava |
| 697837 | conicity | Golpe del cambio (Lotus Elise) |
| 757379 | SoundsLikeYukon | Bullicio del público (salida de la Yukon River Quest) |

Ambiente del taller (`tools/sonido/taller.py` → `public/sonidos/taller.mp3`), también de Freesound y CC0 1.0:

| Id | Autor | Uso |
|---|---|---|
| 877218 | tonu.muzic | Fondo de un taller de coches |
| 349398 | sevenbsb | Pistola neumática |
| 181634 | CapsLok | Carraca |
| 530074 | magnuswaker | Llaves |
| 835174, 835169 | Mihacappy | Golpes y caídas de herramienta |
| 185515 | soneproject | Válvula del compresor |
| 636858 | Alex_hears_things | Amoladora a lo lejos |

Voz del copiloto: modelo `es_ES-davefx-medium` de Piper (https://huggingface.co/rhasspy/piper-voices), datos CC0; frases generadas con `tools/sonido/voz.py`. Piper no se distribuye con el juego.

Voces del público (`tools/sonido/publico.py`): generadas con Piper a partir de `es_ES-davefx` (CC0), `es_MX-ald` (Unlicense), `es_MX-claude` (Apache 2.0) y `es_ES-sharvard` ([Sharvard Corpus](https://datashare.ed.ac.uk/handle/10283/574), CC BY 3.0), y modificadas en altura, timbre y duración. No imitan a ninguna persona real.

## Programas

| Componente | Licencia |
|---|---|
| three | MIT |
| @dimforge/rapier3d-compat | Apache-2.0 |
| react, react-dom | MIT |
| zustand | MIT |
| @supabase/supabase-js | MIT |
| Tailwind CSS | MIT |
| Barlow y Barlow Condensed (vía @fontsource) | SIL OFL 1.1 |
| Vite, vite-plugin-pwa, Workbox, Vitest, ESLint, Playwright, TypeScript (solo desarrollo) | MIT / Apache-2.0 |

Los textos completos están en la carpeta `node_modules/<paquete>/` de cada dependencia.

## Marcas

Las marcas de las pancartas y vallas (Gofio El Alisio, Neumáticos Malpaís, etc.) son inventadas para el juego. Las de Semitua (`public/carteles/semitua.webp`) las ha aportado el dueño del juego y son el 30 % de los carteles.

Los coches recuerdan a modelos reales con el nombre alterado y sin logotipos. No hay relación con ningún fabricante ni organizador. Alterar el nombre reduce el riesgo legal, no lo elimina: conviene revisarlo antes de una publicación abierta o comercial.
