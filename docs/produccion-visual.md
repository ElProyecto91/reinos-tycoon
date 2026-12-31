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
   - Falta: niebla, nublado y amanecer como condiciones propias.
3. **Personas.** Corrección de caras y pelo, objetos en la mano y oficios (prensa, comisarios, asistencia).
4. **Interfaz y rendimiento.** Revisión de pantallas, peso y calidad BAJO/MEDIO/ALTO.

## Regla del paisaje

`flora.ts` es solo dibujo: no entra en la física, y `tests/flora.test.ts` comprueba que nada invade la calzada y que adaptar especies no mueve ningún árbol ni piedra con choque. Así los tiempos y fantasmas anteriores siguen valiendo.

## Cómo se revisa un recurso

`npx vite` y abrir `/tools/visor/`: una página de desarrollo (no se publica) con dos funciones en la consola.

- `ver({ coche, look, giro, alto, lejos, hora, tiempo, pose, polvo, abierto })`: coche o persona en un plató, de cerca y desde cualquier ángulo.
- `escena({ tramo, metro, altura, rumbo, campo, ajustes })`: cualquier punto de un tramo con el motor del juego. De ahí sale el fondo de la portada. Con la escena abierta, `coste()` da llamadas, triángulos y milisegundos por imagen.
