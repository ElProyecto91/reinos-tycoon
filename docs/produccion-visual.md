# Producción visual

Auditoría y plan para llevar el juego a un aspecto fotográfico, por fases. Una fase solo se marca como hecha cuando está generada, integrada, probada y publicada.

## Límites que mandan

- Navegador, móvil de gama media y presupuesto cero: no hay trazado de rayos, ni personajes escaneados, ni captura de movimiento propia.
- Ninguna mejora puede quitar fluidez en BAJO ni cambiar la física: los récords deben seguir valiendo.
- Todo se descarga: cada recurso nuevo se mide en KB antes de entrar.

## Auditoría de partida

| Apartado | Estado encontrado | Peso en la sensación de «amateur» |
|---|---|---|
| Coches | Habitáculo vacío o con muñecos, llantas planas, faros pintados, siempre recién lavados | Muy alto |
| Portada | Foto fija con un coche que no era el del jugador | Alto |
| Carretera | Asfalto uniforme, sin rodadas, parches ni grietas; mojado casi sin reflejo | Muy alto |
| Paisaje | Las cinco islas comparten matas y tonos; poca densidad de monte verde | Alto |
| Tiempo | Solo seco y lluvia; sin niebla, nublado ni amanecer | Medio |
| Público | Buen volumen, pero bocas oscuras, pelo duro y nadie con cámara, móvil ni bandera en la mano | Alto |
| Cámaras | Tres de persecución y capó | Medio |

## Fases

1. **Coches y portada.** Tripulación vestida (mono, guantes, casco, HANS, arnés), habitáculo completo, llantas y neumáticos modelados, frenos, faros con volumen, suciedad que se acumula; cámaras interior, parachoques y rueda; portada con el coche del jugador.
2. **Carretera, islas y tiempo.** Desgaste del asfalto, mojado con reflejos, vegetación y suelo propios de cada isla, más condiciones de cielo.
   - Hecho: identidad por isla (`src/game/world/island.ts`: roca, tierra, casas, asfalto, cielo y calima), flora y cultivos propios (`src/game/stages/flora.ts`: tabaiba, tunera, pitera, drago, platanera, helecho, viña, hoyos de La Geria, bancales), carretera con grietas, sellados, parches, trozos nuevos y goma de frenada, y charcos.
   - Hecho: amanecer, nublado y niebla en bancos (`src/game/world/hours.ts` y `sky.ts`).
3. **Personas.** Corrección de caras y pelo, objetos en la mano y oficios (prensa, comisarios, asistencia). Hecho: ver «Personas».
4. **Interfaz y rendimiento.** Revisión de pantallas, peso y calidad BAJO/MEDIO/ALTO.

## Regla del paisaje

`flora.ts` es solo dibujo: no entra en la física, y `tests/flora.test.ts` comprueba que nada invade la calzada y que adaptar especies no mueve ningún árbol ni piedra con choque. Así los tiempos y fantasmas anteriores siguen valiendo.

## Cómo se revisa un recurso

`npx vite` y abrir `/tools/visor/`: una página de desarrollo (no se publica) con dos funciones en la consola.

- `ver({ coche, look, giro, alto, lejos, hora, tiempo, pose, polvo, abierto })`: coche en un plató, de cerca y desde cualquier ángulo. Con `gente: ['ella_a', …]`, personas; `hacen` les da gesto y objeto, y `coche_a` dice dónde está el coche que miran.
- `escena({ tramo, metro, altura, rumbo, campo, ajustes })`: cualquier punto de un tramo con el motor del juego. De ahí sale el fondo de la portada. Con la escena abierta, `coste()` da llamadas, triángulos y milisegundos por imagen.

## Personas

Los cuerpos y los gestos son de Microsoft Rocketbox (MIT). `tools/blender/gente.py` los prepara y `src/game/world/crowd.ts` los dibuja.

- **Malla:** cada persona es una lista de vértices con tres listas de triángulos (unos 8.000, 3.000 y 600). Al compartir vértices no se rompen la boca ni las costuras, y cada persona elige su nivel según la distancia.
- **Cara:** sonrisa, grito y parpadeo son tres desplazamientos guardados por vértice.
- **Piel, pelo y tela:** una segunda lámina lleva el relieve, la aspereza y dónde hay piel. La luz que atraviesa la piel solo afecta a la parte difusa. Los mechones toman la luz del cráneo que cubren.
- **Gestos:** 15 por esqueleto, comunes a todos los cuerpos. Una sola lámina guarda las poses de todos.
- **Objetos** (`crowdItems.ts`): cuelgan de la mano, de entre las dos manos o del suelo, y cada tipo se dibuja de una vez.
- **Lo que llevan puesto** (`crowdGear.ts`): mochilas y auriculares se cortan al cargar, con las medidas de cada cuerpo; las cintas siguen a la ropa que tocan.
- **Oficios:** el primero de cada grupo es comisario o comisaria; prensa, sanitario y jefes de equipo solo salen en la salida y la meta.
- **Calidades:** baja, 7 personas sin lámina de superficie y como mucho el segundo nivel; media, 16; alta, 24 con la cara al doble de detalle, que no se guarda para jugar sin conexión.

Coste medido con el visor en Moya–Gáldar, a 6 m de la salida, frente a la versión anterior (640×320, dibujado por software: sirve para comparar, no como rendimiento real):

| Calidad | Triángulos antes | Ahora | Milisegundos antes | Ahora |
| --- | --- | --- | --- | --- |
| Baja | 390.000 | 306.000 | 465 | 403 |
| Media | 714.000 | 645.000 | 661 | 720 |
| Alta | 839.000 | 971.000 | 911 | 1.032 |
