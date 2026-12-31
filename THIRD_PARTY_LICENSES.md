# Licencias de terceros

Todo es gratuito. No hay modelos de coches ni logotipos descargados: carrocerías e iconos se generan por código en este repositorio.

## Datos geográficos

| Datos | Uso | Licencia y atribución |
|---|---|---|
| Overture Maps (carreteras y edificios) | `public/stages/*/tramo.json`, `src/data/stages/trazados.json` | ODbL 1.0. © OpenStreetMap contributors, Overture Maps Foundation. **Esos archivos son una base de datos derivada y se distribuyen también bajo ODbL.** |
| Copernicus DEM GLO-30 | `relieve.bin`, `public/stages/islas/*.bin` | Uso libre con aviso: © DLR e.V. 2010-2014 y © Airbus Defence and Space GmbH 2014-2018, proporcionado en el marco de COPERNICUS por la Unión Europea y la ESA; todos los derechos reservados |
| Copernicus Sentinel-2 | `satelite.jpg`, `vegetacion.bin`, `public/stages/islas/*.jpg` | Uso libre con aviso: contiene datos Copernicus Sentinel modificados (2026) |

## Materiales, plantas y cielos

Poly Haven (https://polyhaven.com), CC0 1.0:

- **Reducidos y combinados en `public/materiales/`:** tarred_gravel, asphalt_04, rock_face_03, rocks_ground_02, forrest_ground_01, brown_mud_rocks_01, rock_wall_13, clay_roof_tiles_02, sunflowers_puresky, overcast_soil_puresky.
- **Plantas escaneadas, fotografiadas con Blender en `public/plantas/`:** pine_tree_01, island_tree_02, tree_small_02, searsia_burchellii, searsia_lucida, wild_rooibos_bush, leipoldtia_schultzei, othonna_cerarioides, grass_medium_01, grass_medium_02. Los cardones y la palmera canaria son modelos propios (`tools/blender/canarias.py`).
- **Roca escaneada, simplificada con Blender (`risco_*`, `pena_*`):** namaqualand_cliff_01, namaqualand_cliff_02, namaqualand_boulder_02, namaqualand_boulder_03.
- **Fachadas modeladas en Blender (`fachada*`), con revoco y madera de** white_plaster_02 y brown_planks_03.

## Sonido y voz

Grabaciones de Freesound (https://freesound.org), todas CC0 1.0, cortadas y convertidas en bucles con `tools/sonido/motor.py` → `public/sonidos/`:

| Id | Autor | Uso |
|---|---|---|
| 141459 | escortmarius | Motor atmosférico y ralentí (Ford Escort Mk3) |
| 141240 | lovretta | Motor turbo a fondo y retención (Renault 19) |
| 71739 | audible-edge | Derrape sobre asfalto |
| 521272 | leo153 | Rodar sobre grava |
| 697837 | conicity | Golpe del cambio (Lotus Elise) |

Voz del copiloto: modelo `es_ES-davefx-medium` de Piper (https://huggingface.co/rhasspy/piper-voices), datos CC0; frases generadas con `tools/sonido/voz.py`. Piper no se distribuye con el juego.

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

Los coches recuerdan a modelos reales con el nombre alterado y sin logotipos. No hay relación con ningún fabricante ni organizador. Alterar el nombre reduce el riesgo legal, no lo elimina: conviene revisarlo antes de una publicación abierta o comercial.
