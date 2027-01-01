# Auditoría integral · Rally Canarias

Fecha: 31 de diciembre de 2026. Versión auditada: `f306a64`, la misma que está publicada en rally-canarias.vercel.app.

Durante la auditoría **no se ha modificado el juego, la base de datos ni la web publicada**. Solo se añaden este documento y sus capturas (`docs/auditoria/`).

**Cómo leer los estados**

| Marca | Significado |
|---|---|
| ✅ FUNCIONA Y HA SIDO PROBADO | Ejecutado en esta auditoría, con resultado |
| 🟡 EXISTE PERO NO HA SIDO PROBADO | Está en el código; no se ha ejecutado aquí |
| 🟠 ESTÁ INCOMPLETO | Funciona en parte o le falta algo pedido |
| ❌ NO EXISTE | No está en el código |
| ⚪ NO SE HA PODIDO VERIFICAR | Hace falta un equipo o servicio del que aquí no se dispone |

**Qué límites tienen las medidas**

- Quien conduce es un piloto automático, no una persona. «Ritmo 7,2 / 8,5 / 9 / 10,5» es la aceleración lateral que busca, en m/s². El límite físico de los coches está en torno a 10,7–11,8.
- Los «dedos simulados» son ese mismo piloto pulsando todo o nada, con una decisión cada 0,1 s y 0,1 s de retraso. Sirven para comparar coches, no para predecir a una persona concreta.
- Las imágenes se han dibujado por software. Valen para juzgar el aspecto y contar trabajo gráfico; **no dicen los fotogramas por segundo de un teléfono**.
- El sonido se ha auditado leyendo el código y los archivos. No se ha escuchado.
- Los guiones de medida eran temporales y no se han añadido al repositorio. El punto 20 propone cuáles convertir en pruebas permanentes.

---

## 1. Resumen ejecutivo

El juego está completo, es estable en las pruebas y tiene un aspecto muy por encima de lo habitual en un navegador. Pero **la competición todavía no es justa**, y la competición es su razón de ser. Cuatro problemas lo explican:

1. **Una marca falsa puede ganar la jornada y ya no se puede anular.** Se ha enviado un tiempo inventado de 29,8 s en un tramo de 49,6 s. El servidor lo marcó como sospechoso y aun así le dio la victoria y 500 créditos. Al día siguiente, anularlo devuelve `jornada_cerrada`.
2. **Quitar las ayudas rompió el equilibrio entre coches.** En condiciones de liga, la diferencia entre el mejor y el peor coche es de 2,7 s en seco y 6,5 s en mojado, en tramos de 50 s. Los más rápidos son los modestos (106, Saxo, Swift, Golf) y no los de cuatro ruedas motrices. La prueba automática que vigila el equilibrio no lo detecta porque corre con ayudas.
3. **Los cuatro coches de tracción trasera son casi imposibles con botones.** Sin ayudas, los dedos simulados terminan 2 de 48 carreras; con ayudas altas, 47 de 48. En Android solo hay botones de todo o nada.
4. **Nadie ha medido el juego en un teléfono Android.** En calidad baja dibuja unas 436 órdenes y 341.000 triángulos por imagen, una carga alta para gama media.

Lo mejor: estructura diaria de la liga, taller, permisos de la base de datos, repeticiones, variedad de los tramos reales y motor de física.

**Nota general: 6 / 10.** Buena base; necesita justicia competitiva, control táctil y carretera con vida antes que más adornos.

---

## 2. Arquitectura actual

| Pieza | Tecnología | Comentario |
|---|---|---|
| Interfaz | React 19, TypeScript, Tailwind 4, Zustand | Rutas por `#`, páginas 3D cargadas al entrar (`src/app/App.tsx`) |
| Dibujo | Three.js | Materiales con código propio para suelo, carretera, coches y público |
| Física | Rapier (choques) y modelo propio de neumático y transmisión | 120 pasos por segundo, independiente de los fotogramas (`src/game/engine/session.ts:55`) |
| Instalable | vite-plugin-pwa | 284 archivos, unos 30 MB. Se actualiza sola |
| Servidor | Supabase gratuito: PostgreSQL con permisos por fila | 27 tablas públicas, 14 migraciones en el repositorio, funciones `cuentas` y `avisos` |
| Publicación | Vercel gratuito | Sin dominio de pago |
| Datos | Relieve, carreteras y satélite abiertos | 61 tramos, 668 km; 97 tramos cortos de liga |

Tamaño: unas 30.000 líneas, 110 MB de recursos (51 de tramos, 38 de sonido, 9 de público). **Coste actual: 0 €.**

Puntos débiles de la arquitectura:

- La integración continua se lanza con cada cambio de la rama, porque hay una petición de cambios abierta (corregido: este informe decía lo contrario). Le faltaba abrir el juego en un navegador.
- El paquete principal es un único archivo de 1.414 kB (382 kB comprimido).
- El fichero más cargado es `src/game/engine/game.ts`, con 870 líneas y muchas responsabilidades.

---

## 3. Inventario de funcionalidades

| Función | Estado | Prueba |
|---|---|---|
| Carrera libre en 61 tramos | ✅ | Los 61 se terminan, con 0 penalizaciones |
| 16 coches con física propia | ✅ | Banco de pruebas de los 16 |
| Siete cámaras | ✅ parcial | Vistas aquí: media, cercana, interior y capó. Lejana, parachoques y rueda: 🟡 |
| Día, amanecer, nublado, niebla, atardecer, noche, lluvia | ✅ parcial | Vistos día, nublado con lluvia, niebla y noche |
| Daños de 10 piezas y abandono | ✅ | Prueba de extremo a extremo «abandono» |
| Repetición con cuatro cámaras | ✅ | Prueba de humo |
| Repetición conjunta de la liga | ✅ | Pruebas «carrera» y «gestión» |
| Cuentas sin correo, ligas con enlace | ✅ | Prueba «enlace» |
| Liga diaria, tres intentos, votación, cierre | ✅ | Prueba «gestión» y 50 personas simultáneas |
| Taller en tiempo real | ✅ | Pruebas de base de datos y «gestión» |
| Mejoras y créditos | ✅ | Funcionan; su diseño se critica en el punto 9 |
| Panel de administración | ✅ | Prueba «admin» |
| Notificaciones | 🟠 | La lógica pasa las pruebas; la llegada a un móvil real, ⚪ |
| Actualización automática | ✅ | Prueba «versión» |
| Uso sin conexión | ✅ | Prueba de humo |
| Mando | 🟡 | Código en `src/game/controls/input.ts:74-92`; sin mando físico, ⚪ |
| Volante analógico táctil, inclinación, sensibilidad | ❌ | — |
| Vibración del teléfono o del mando | ❌ | — |
| Reasignar teclas o botones del mando | ❌ | Los botones táctiles sí se pueden mover |
| Tramos de tierra | ❌ | Solo asfalto, arcén y terreno exterior |
| Baches, charcos o grava que afecten al agarre | ❌ | Son solo dibujo |
| Comprobación de tiempos volviendo a simular | ❌ | — |

---

## 4. Auditoría visual

![Las siete islas y un segundo coche](docs/auditoria/01-islas.jpg)
![Noche, lluvia, niebla y salida](docs/auditoria/02-tiempo-y-salida.jpg)

### Vehículos

![Coches en el garaje](docs/auditoria/04-coches.jpg)

| Apartado | Nota | Qué falta |
|---|---|---|
| Modelos | 5 | Se reconocen por silueta y decoración, pero nacen de un mismo sistema de secciones: laterales, puertas y pasos de rueda se parecen demasiado |
| Proporciones | 6 | Creíbles. El Impreza sale con dos puertas; el M3 E30, muy simplificado |
| Carrocería | 5 | Falta relieve: juntas, tiradores, rejillas, tomas de aire |
| Cristales | 6 | Se ve el interior; reflejo pobre y bordes dentados |
| Faros y pilotos | 5 | Tienen volumen, pero sin interior creíble de cerca |
| Llantas, neumáticos, frenos | 7 | Radios, disco y pinza modelados, letras en la goma |
| Interior y salpicadero | 5 | Volante, pantalla y botones existen; superficies lisas, guantes grises, igual en todos |
| Asientos y tripulación | 6 | Dos personas con casco y arneses; poca expresión |
| Texturas y reflejos | 6 | Suciedad progresiva bien resuelta; pintura plana |
| Daños visibles | 5 | La chapa se hunde y se ve en el taller; no caen piezas ni se rompen cristales |
| Suspensión y ruedas | 6 | Se mueven con la física; la carretera lisa apenas lo luce |

### Escenarios

![Público](docs/auditoria/07-publico.jpg)

| Apartado | Nota | Qué falta |
|---|---|---|
| Carreteras y asfalto | 7 | Grietas, parches y líneas convincentes |
| Montañas y paisaje | 7 | Relieve real con foto de satélite; falta detalle a media distancia |
| Vegetación canaria | 7 | Palmera, pino, platanera, tabaiba y drago; se repiten |
| Muros de piedra y guardarraíles | 7 | Bien; el guardarraíl se quema de blanco a contraluz |
| Rocas y barrancos | 5 | Las rocas parecen redondeadas y blandas, y se repite la misma forma |
| Casas tradicionales | 5 | **Las laderas atraviesan fachadas y entierran puertas** (imagen siguiente) |
| Señales, decoración y publicidad | 7 | Con personalidad; algunas pancartas pierden la línea inferior bajo el terreno |
| Público | 7 | Variado y animado; algo rígido de cerca |

![Ladera que atraviesa una casa y coche sin sombra de contacto](docs/auditoria/06-defectos.jpg)

### Luz y efectos

| Apartado | Nota | Qué falta |
|---|---|---|
| Luz natural | 7 | Buena variación por isla; exceso de brillo a contraluz |
| Sombras | 6 | Correctas; en calidad baja no hay |
| Reflejos | 5 | Aproximados |
| Oclusión ambiental | 2 | ❌ No existe: ruedas y coche parecen flotar |
| Polvo y humo | 6 | Presentes; poco volumen |
| Lluvia | 7 | Asfalto brillante, gotas y agua pulverizada |
| Niebla | 7 | Creíble |
| Efectos de frenada | 5 | Marcas y luces; sin discos incandescentes |
| Efectos de daño | 5 | Chispas y chapa hundida; hay vapor del radiador que crece con la avería (🟡), sin llamas ni piezas sueltas |

---

## 5. Auditoría de conducción

### Medido en llano, asfalto seco y sin ayudas

| Coche | Tracción | 0–100 km/h | Punta | Frenada 100–0 | Agarre lateral |
|---|---|---|---|---|---|
| Peugiot 208 | delantera | 6,1 s | 169 | 36 m | 1,16 g |
| Citroem Saxo | delantera | 6,3 s | 159 | 39 m | 1,20 g |
| Skoba Favia | total | 4,3 s | 192 | 33 m | 1,09 g |
| Toyoda Yariz | total | 4,3 s | 196 | 34 m | 1,09 g |
| Subaro Impresa | total | 4,6 s | 192 | 35 m | 1,10 g |
| Fort Fokus | total | 4,2 s | 196 | 32 m | 1,08 g |
| BMV M3 E30 | trasera | 5,8 s | 176 | 40 m | 1,11 g |
| Fort Siera | trasera | 5,9 s | 183 | 38 m | 1,11 g |

| Aspecto | Resultado | Valoración |
|---|---|---|
| Aceleración y punta | Cifras plausibles y distintas | ✅ Bien |
| Frenada y transferencia de peso | El eje delantero carga entre el 68 y el 82 % al frenar | ✅ Bien |
| Balanceo y cabeceo | 1–2° | Coches muy rígidos: poca sensación de peso |
| Tracción trasera | Gas a fondo en curva: hasta 77° de deriva | Distinta, pero castiga demasiado |
| Tracción delantera y total | Gas a fondo en curva: 1–3°; al soltar gas, 1–2° | **Van sobre raíles**: sin freno de mano no hay derrape |
| Freno de mano | Unos 70° en todos | ✅ Funciona |
| Superficies | 80–0 km/h: 22 m en seco; en mojado, 35 con lluvia y 50 con neumático seco | ✅ Diferencias claras |
| Caídas de 0,5 y 1 m | Pico de 3 g | ✅ Bien |
| Caída de 2 m | Pico de 22–38 g | Golpe seco al hacer tope |
| Baches | Aceleración vertical media de 0,11 g | ❌ La calzada es una cinta lisa (`src/game/stages/road.ts:41-45`) |
| Choques | Una sola caja simple por coche | Correcto, poco matizado |

### Equilibrio en condiciones de liga

Doce tramos de liga, los 16 coches, sin ayudas y sin daños. Pérdida media por tramo frente al mejor:

| Coche | Seco, ritmo 7,2 | Mojado con neumático de lluvia |
|---|---|---|
| 106, Saxo, Swift, Golf | 0 – 0,3 s | 0 – 0,5 s |
| Clio, 208 | 0,7 – 0,9 s | 1,2 – 2,6 s |
| Los seis de tracción total | 0,8 – 1,0 s | 1,2 – 1,8 s |
| M3 E30, M3 E36, Manta | 1,2 – 1,8 s | 3,8 – 4,4 s |
| Sierra | 2,7 s | 6,5 s |

Cada coche tiene su agarre ajustado para igualarlos **con ayudas**. Al quitarlas, ese ajuste dejó de valer. `tests/balance.test.ts` no indica las ayudas y por eso sigue en verde.

### Con botones, sin ayudas

| Coche | Sin ayudas | Ayudas medias | Ayudas altas |
|---|---|---|---|
| Saxo (delantera) | 16 de 16 | 16 de 16 | 15 de 16 |
| Favia (total) | 16 de 16 | 16 de 16 | 15 de 16 |
| M3 E30, M3 E36 y Sierra (trasera) | **2 de 48** | 28 de 48 | 47 de 48 |

Prueba adicional: un acelerador que sube poco a poco al mantener el botón mejora a los de trasera a ritmo prudente, de 9 a 15 de 18. Ayuda, pero no basta. Hace falta control analógico y un comportamiento trasero más progresivo.

### Ayudas que siguen activas aunque se elija «ninguna»

- Límite residual de patinamiento y de bloqueo de frenos (`src/game/vehicles/vehicleSim.ts:467-474`).
- Enderezado automático cuando el coche se inclina (`vehicleSim.ts:552-558`).
- Empuje de hasta 0,75 g para salir de un atasco por debajo de 4 m/s (`vehicleSim.ts:520-530`).

Son iguales para todos y evitan frustración. No son trampa, pero `docs/ligas.md` dice «sin ayudas» y no lo aclara.

### Cámaras

![Cámaras y pantalla del móvil](docs/auditoria/03-camaras-y-movil.jpg)

Las exteriores siguen bien al coche. En la interior, el velocímetro y la silueta de daños tapaban parte del salpicadero (corregido después: desde dentro se reducen y suben a la esquina). En la de capó, la franja inferior del coche ocupa demasiado y muestra reflejos extraños.

---

## 6. Auditoría de los tramos

| Aspecto | Resultado |
|---|---|
| Se pueden terminar | ✅ 61 de 61 largos y 97 de 97 de liga |
| Duración de liga | ✅ 49–52 s a ritmo normal; 45–48 s a ritmo alto |
| Al límite del coche | 43–46 s: en 69 de 97 el mejor tiempo hallado baja de 45 s |
| Longitud y velocidad media | 720–1.400 m; 57–105 km/h |
| Anchura | 6,0–8,4 m |
| Pendiente | De −14 a +14 % |
| Curvas | 5–17 por tramo; 102 horquillas repartidas en 54 tramos |
| Barreras | Mediana del 52 % del recorrido |
| Saltos | ❌ En la práctica no hay: solo 1 de 97 separa el coche del suelo más de 0,15 s |
| Salida, meta y cronómetro | ✅ La meta solo vale bajo el arco |
| Fuera de pista y rescate | ✅ +10 s (`src/game/engine/simulation.ts:213-221`) |

**Atajos.** En 430 intentos de recorte en 43 tramos, no apareció ningún atajo grande que se salte carretera. Pero cortar por el arcén gana más de 0,2 s sin sanción en 157 casos, con un máximo de 1,2 s. La sanción solo salta en curvas de menos de 45 m de radio (`src/game/stages/track.ts:158`) y a partir de 1,7 m fuera de la calzada (`simulation.ts:199`). En ligas que se deciden por décimas, importa.

**Apoyarse en las barreras** no compensa: el piloto que va a fondo contra ellas nunca bate al normal.

**Autenticidad.** De 61 tramos, 12 tienen la carretera contrastada, 42 se han deducido de los pueblos anunciados y 7 son recorridos propios. El juego lo dice en cada ficha.

---

## 7. Garaje y taller

![Taller y abandono](docs/auditoria/05-taller-y-abandono.jpg)

| Punto | Estado |
|---|---|
| Vista 3D, giro y selección | ✅ |
| Estadísticas, mejoras, daños e historial | ✅ |
| Reparar cuesta solo tiempo real, nunca créditos | ✅ 5, 15, 30, 45 o 60 minutos |
| La reparación sigue con el navegador cerrado | ✅ La calcula el servidor con su reloj |
| El coche en reparación se bloquea y se puede usar otro | ✅ |
| Visor 3D a la vista al entrar en el garaje | 🟠 En pantallas bajas queda debajo de la lista de 16 coches |
| Animación de reparación o mecánicos | ❌ |

---

## 8. Ligas

| Regla | Estado | Prueba |
|---|---|---|
| Hasta 50 personas | ✅ | Entran 50; la 51 recibe `grupo_completo` |
| Mínimo de 20 | ❌ | Se permite cualquier número; no lo recomiendo imponer |
| Tres intentos y nunca un cuarto | ✅ | 12 salidas simultáneas: se acepta una |
| Tramo distinto cada día | ✅ | Pruebas de base de datos |
| Daños solo del mejor intento | ✅ | Pruebas de base de datos |
| Voto unánime | ✅ | Votos simultáneos: avanza una vez |
| Cierre automático al acabar el día | ✅ | Medianoche peninsular, **23:00 en Canarias** |
| Nunca dos jornadas abiertas | ✅ | Índice único en la base de datos |
| Resultados comprobables | 🟠 | Se detecta lo burdo; ver punto 11 |

Problemas de diseño:

- **Lo sospechoso gana.** `ligas.sql:240` y `:259` cuentan igual lo válido y lo que está en revisión; `:637` impide corregirlo después del cierre.
- Una persona que no corre impide adelantar la jornada. Es la regla pedida, pero con 20–50 personas la votación casi nunca servirá.
- Quien cierra el juego a mitad de intento lo deja «en curso» y retrasa el voto y el aviso.
- El día acaba a las 23:00 para quien juega en Canarias.

`ligas.sql` es `supabase/migrations/20261231000300_ligas.sql` en todo el documento.

---

## 9. Economía

✅ El libro de movimientos funciona: no hay pagos dobles, no se puede mejorar sin saldo y nadie ve el saldo ajeno.

Simulación de 300 ligas por caso, con habilidades repartidas de forma normal:

| Liga | Quien más gana | Persona mediana | Créditos que se llevan los cinco primeros | Con algún premio de puesto |
|---|---|---|---|---|
| 20 personas, 10 días | 4.780 | 255 | 75 % | 7–8 personas |
| 20 personas, 30 días | 14.300 | 780 | 75 % | 8–9 |
| 50 personas, 10 días | 4.710 | 250 | 53 % | 8–9 |
| 50 personas, 30 días | 14.000 | 750 | 52 % | 10–12 |

- La mayoría cobra 25 créditos al día y compra su primera mejora el cuarto día.
- Quien gana acumula miles de créditos sin nada en qué gastarlos.
- **Las mejoras apenas se notan.** Con los diez niveles permitidos se ganan entre 0,3 y 0,8 s por tramo, menos que la diferencia entre dos coches sin mejorar.
- La mejora «Dirección» no movió el tiempo del piloto automático más de 0,01 s en 14 pruebas; en otra tanda de 5 tramos lo empeoró 1,3 s de media, probablemente por una salida de pista. Puede ayudar a una persona, pero no está demostrado.

El riesgo de «el rico gana siempre» es pequeño. El problema real es el contrario: **la progresión no emociona a casi nadie**.

---

## 10. Multijugador

| Punto | Estado |
|---|---|
| Registro, enlace, permisos y sala privada | ✅ |
| 50 personas a la vez | ✅ Salir, enviar y consultar: menos de 0,25 s, 0 errores (servidor local) |
| 50 consultas en el instante del cambio de día | ✅ Un solo cierre, 0 pagos dobles |
| Envío repetido | ✅ 8 envíos iguales cuentan como uno |
| Reconexión | ✅ El tiempo queda guardado y se envía al volver la red |
| Tráfico | 🟠 La página de la liga pide unos 93 kB sin comprimir cada 20 s (`src/pages/online/LeaguePage.tsx:413`) |
| Rendimiento con el servidor real | ⚪ Medido solo en local |

Con 50 personas mirando la liga 15 minutos al día serían unos 6 GB al mes sin comprimir, por encima de los 5 GB del plan gratuito. La compresión lo reducirá mucho, pero no se ha medido.

---

## 11. Seguridad

### Lo que resiste

- Las 27 tablas públicas rechazan leer sin cuenta. Las pruebas de permisos (`supabase/tests/10_seguridad.sql` y siguientes) confirman que nadie escribe en datos ajenos.
- Alguien de fuera solo ve el catálogo público y su propio perfil.
- Enviar el tiempo de otra persona: `sin_permiso`. Cambiar uno ya enviado: `intento_ya_enviado`. Repetir intento de más: `sin_intentos`.
- Enviar 50 s nada más salir: `no_valido`.
- Sin claves secretas en el paquete del navegador. Los avisos de Supabase son esperados: 46 funciones controladas y 10 tablas internas cerradas.

### Trampas posibles hoy

| Trampa | Resultado probado | Protección realista a 0 € |
|---|---|---|
| Inventar un tiempo creíble (76 % de la referencia) sin conducir | **Aceptado como válido** | Exigir la grabación de los mandos y volver a simularla |
| Inventar uno exagerado (60 %) | En revisión, **pero gana y cobra** | Lo sospechoso no puntúa hasta aprobarlo |
| Decir que el coche llegó sin daños | Aceptado | La misma simulación los calcula |
| Repetir el intento hasta que salga bien, borrando una marca local (`src/systems/online/official.ts:36-42`) | Un envío 13 minutos después de la salida entra como válido | Bajar el margen de 15 minutos (`ligas.sql:476`) y avisar en el servidor al empezar a correr |
| Agotar las 60 altas anónimas diarias | Bloquea ligas nuevas a todo el mundo | Límite por origen, además del global |

**La nueva simulación es viable.** Dos ejecuciones con los mismos mandos dan el mismo resultado exacto, y repetir un tramo de liga cuesta 0,28 s. Puede hacerla el dispositivo de otra persona de la liga, sin servidor de pago. Falta comprobar que móviles y navegadores distintos coincidan. No sería una protección absoluta: nada lo es si la carrera se simula en el dispositivo de quien juega.

### Otros

- En los campeonatos, quien administra puede borrar un tramo en marcha y con él **desaparecen los intentos de todos** (probado: de 1 a 0). Permiso en `supabase/migrations/20261230000200_seguridad.sql:336` y `:363`; borrado en cascada en `20261230000100_esquema.sql:106`.
- Falta una política de seguridad de contenido en `vercel.json`.
- Quien pierde el dispositivo y no guardó su enlace depende de quien administra.

---

## 12. Android y PC

### Android

| Punto | Estado |
|---|---|
| Fotogramas, temperatura, batería y memoria reales | ⚪ **Sin medir en ningún teléfono** |
| Pantalla de 640×360 | 🟠 Se juega; la tercera nota del copiloto toca el reloj |
| Botones de tamaño y posición ajustables | ✅ |
| Dirección analógica, inclinación y sensibilidad | ❌ `src/game/controls/input.ts:70` |
| Vibración | ❌ |
| Evitar que la pantalla se apague | ❌ |
| Bloqueo en horizontal | ❌ `vite.config.ts:42` admite cualquier orientación |
| Llamada o cambio de aplicación en carrera oficial | 🟠 Pausa y marca el intento para revisión |

| Calidad | Órdenes de dibujo | Triángulos | Memoria de JavaScript | Descarga por tramo |
|---|---|---|---|---|
| Bajo | 436 | 341.000 | 269 MB | 20 MB |
| Medio | 593 | 457.000 | 287 MB | 23 MB |
| Alto | 540–920 | 394.000–1.000.000 | 161–394 MB | 23–28 MB |

Con la aplicación instalada, parte de esa descarga ya está en el teléfono.

### PC

| Punto | Estado |
|---|---|
| Teclado | ✅ |
| Mando | 🟡 Asignación fija |
| Volante con pedales | ⚪ Probablemente mal, porque el mando se lee con un formato fijo |
| Ratón para conducir, teclas configurables | ❌ |
| Pantalla completa | 🟠 Se pide sola en táctil; en PC no hay botón (`src/app/fullscreen.ts:10`) |
| Chromium | ✅ |
| Firefox, Edge y Safari | ⚪ |
| Errores de consola en 24 pantallas | ✅ Ninguno; un aviso por una opción de sombras retirada (`src/game/vehicles/showroom.ts:43`) |

---

## 13. Audio

| Sonido | Estado |
|---|---|
| Motor | 🟠 Grabaciones reales, pero solo dos familias (turbo y atmosférico) para 16 coches (`src/game/audio/audioEngine.ts:213-216`) |
| Cambio, retención, turbo | 🟡 |
| Escape propio por coche | ❌ |
| Derrape, tierra y viento | 🟡 |
| Chirrido de frenos | ❌ |
| Suspensión y baches | ❌ |
| Choques | 🟠 Sintetizados, siempre parecidos (`audioEngine.ts:457`) |
| Motor dañado | ❌ El sonido no recibe el estado del coche |
| Diferencia entre dentro y fuera | ❌ |
| Copiloto y público con frases canarias | 🟡 |
| Sonidos de la interfaz | ❌ |

El sonido sigue velocidad y revoluciones, pero no el estado del coche.

---

## 14. Puntuaciones

| Área | Nota | Justificación |
|---|---|---|
| Calidad visual | 7 | Muy alta para un navegador; faltan sombra de contacto, casas bien asentadas y rocas creíbles |
| Vehículos | 5 | Reconocibles, buenas ruedas; carrocerías demasiado parecidas |
| Escenarios | 7 | Siete islas distintas con relieve real; defectos de cerca |
| Conducción | 5 | Buena en coches de tracción delantera y total; trasera con botones, casi imposible |
| Física | 7 | Modelo serio y constante; carretera lisa y derrape pobre |
| Tramos | 7 | Reales, variados y todos terminables; sin saltos ni tierra, y se puede recortar |
| Audio | 5 | Base grabada; faltan frenos, suspensión, daños e interior |
| Interfaz | 7 | Clara y con identidad; detalles en pantallas pequeñas |
| Garaje | 7 | Completo; el 3D queda oculto en pantallas bajas |
| Taller | 8 | Cumple todas las reglas y está probado |
| Ligas | 6 | Reglas muy sólidas; una marca sospechosa gana sin remedio |
| Multijugador | 7 | Aguanta 50 simultáneos sin errores en local |
| Economía | 4 | Correcta técnicamente; aburrida para la mayoría |
| Seguridad | 6 | Datos muy bien protegidos; tiempos, no |
| Rendimiento Android | 4 (provisional) | Sin medir y con carga alta en calidad baja |
| Rendimiento PC | 7 (provisional) | Carga razonable; sin medir en una gráfica real |
| **Calidad general** | **6** | Excelente base técnica; falta justicia, control y emoción |

---

## 15. Problemas encontrados

Prioridad: 1 es lo primero. Dificultad: baja, media o alta.

### CRÍTICO

**C1 · Una marca sospechosa gana, cobra y no se puede anular**
- Ubicación: `ligas.sql:240`, `:259`, `:637`.
- Causa: «en revisión» se trata como válida y la revisión se cierra con el día.
- Consecuencia: 500 créditos y victoria para un tiempo inventado.
- Solución: que no puntúe hasta aprobarse y permitir corregir una jornada cerrada, con movimientos compensatorios.
- Prioridad 1 · Dificultad media · Requiere migración autorizada.

**C2 · Coches de tracción trasera casi inconducibles con botones**
- Ubicación: `src/game/controls/input.ts:68-70`, `src/game/vehicles/vehicleSim.ts:430`, `:467-470`.
- Causa: pedales y volante de todo o nada unidos a ayudas en cero.
- Consecuencia: 4 de 16 coches son una trampa para quien juega en móvil.
- Solución: volante y pedales táctiles analógicos, respuesta progresiva en teclado y pérdida de agarre trasera más gradual. **Sin devolver las ayudas.**
- Prioridad 1 · Dificultad media.

### ALTO

**A1 · La elección del coche decide la liga**
- Ubicación: `src/data/cars/index.ts` (agarres), `tests/balance.test.ts:15`.
- Causa: ajuste hecho con ayudas y prueba que no usa las condiciones de liga.
- Consecuencia: hasta 2,7 s en seco y 6,5 s en mojado.
- Solución: reajustar sin ayudas, en seco y mojado, y cambiar la prueba. Invalida la comparación con récords anteriores.
- Prioridad 1 · Dificultad media.

**A2 · Tiempo falso creíble aceptado como válido**
- Ubicación: `ligas.sql:447-484`.
- Causa: el servidor solo comprueba coherencia.
- Consecuencia: cualquiera con conocimientos puede ganar sin conducir.
- Solución: grabar los mandos y volver a simular al menos los cinco primeros.
- Prioridad 2 · Dificultad alta.

**A3 · Se puede repetir un intento en secreto**
- Ubicación: `src/systems/online/official.ts:36-42`, `ligas.sql:476`.
- Causa: la marca de «ya he salido» vive en el dispositivo.
- Consecuencia: unos 15 minutos de práctica por intento.
- Solución: registrar la salida real en el servidor y ajustar el margen.
- Prioridad 2 · Dificultad baja.

**A4 · Rendimiento en Android desconocido y carga alta**
- Ubicación: `src/game/engine/quality.ts:19-33`.
- Causa: no hay medición en equipos reales.
- Consecuencia: tirones, calor y abandono sin saberlo.
- Solución: panel de medición propio, prueba en 3–4 teléfonos y reducción de órdenes de dibujo en «bajo».
- Prioridad 1 (medir) · Dificultad baja medir, alta optimizar.

**A5 · Progresión sin interés para la mayoría**
- Ubicación: `src/data/cars/upgrades.ts:20-30` y premios por defecto de la liga.
- Causa: premio para cinco puestos, resto con 25 créditos, y mejoras de efecto muy pequeño.
- Consecuencia: 10–45 personas sin motivo para volver.
- Solución: premios escalonados para todos, objetivos personales y recompensas estéticas.
- Prioridad 3 · Dificultad media.

**A6 · Borrar un tramo de campeonato elimina los intentos de todos**
- Ubicación: `20261230000200_seguridad.sql:336`, `:363`; `20261230000100_esquema.sql:106`.
- Causa: el permiso de borrar sigue activo tras publicar.
- Consecuencia: pérdida irreversible de resultados.
- Solución: permitirlo solo en borrador.
- Prioridad 1 · Dificultad baja · Requiere migración autorizada.

**A7 · Las pruebas automáticas no abren el juego**
- Ubicación: `.github/workflows/ci.yml`.
- Corrección: la primera versión de este informe decía que nada se comprobaba solo. Era un error: tipos, estilo, unidad, compilación y base de datos sí se ejecutan con cada cambio, porque la rama tiene una propuesta de cambios abierta.
- Causa: falta la parte de navegador.
- Consecuencia: una pantalla rota puede llegar a producción si nadie lanza esas pruebas a mano.
- Solución: añadir el recorrido en móvil, en escritorio y de liga.
- Prioridad 1 · Dificultad baja.

### MEDIO

| Id | Descripción | Archivo | Causa | Consecuencia | Solución | Prioridad | Dificultad |
|---|---|---|---|---|---|---|---|
| M1 | Carretera sin baches | `src/game/stages/road.ts:41-45` | Cinta lisa | Conducción plana, suspensión invisible | Rugosidad suave en la malla física | 2 | Media |
| M2 | Recortes sin sanción de hasta 1,2 s | `track.ts:158`, `simulation.ts:199` | Umbral amplio | Ventaja para quien corta | Arcén con menos agarre o umbral menor | 2 | Baja |
| M3 | Sin derrape en delantera y total | `vehicleSim.ts:425-476` | Trasera demasiado estable | Poco espectáculo | Más rotación al soltar gas y frenar | 2 | Media |
| M4 | Golpe seco en caídas de 2 m | `vehicleSim.ts:141` | Choque directo al hacer tope | Picos de 22–38 g | Tope de suspensión progresivo | 3 | Media |
| M5 | Laderas que atraviesan casas | `src/game/stages/terrain.ts:12-23` | El terreno no tiene en cuenta los edificios | Rompe el realismo | Allanar alrededor de cada casa | 2 | Media |
| M6 | Sin sombra de contacto | `src/game/engine/renderer.ts` | No hay oclusión | El coche flota | Sombra barata bajo coche y ruedas; oclusión solo en «alto» | 2 | Media |
| M7 | El sonido ignora los daños, frenos y suspensión | `audioEngine.ts` | No recibe esos datos | Coche sin vida | Añadir capas y estado | 3 | Media |
| M8 | La llamada marca el intento | `game.ts:198-200` | Toda pausa se trata igual | Falsos sospechosos; con C1 corregido les quitaría la victoria | Distinguir interrupciones y permitir una | 1, junto a C1 | Baja |
| M9 | Altas anónimas agotables | `20261231000500_ligas_con_enlace.sql:12-20` | Un único contador | Nadie puede crear liga ese día | Límite por origen | 2 | Media |
| M10 | Consultas pesadas cada 20 s | `LeaguePage.tsx:413` | Se vuelve a pedir todo | Riesgo para la cuota gratuita | Pedir solo si algo cambió | 3 | Media |
| M11 | Sin vibración, pantalla siempre encendida ni sensibilidad | `src/game/controls/input.ts` | No implementado | Peor control en móvil | Añadirlo con opciones | 1, junto a C2 | Baja |
| M12 | Mando y teclas fijos | `input.ts:6-15`, `:74-92` | Asignación escrita en código | Volantes y mandos raros no sirven | Pantalla de asignación | 3 | Media |
| M13 | Un solo ausente bloquea el adelanto | `ligas.sql:586-606` | Regla de unanimidad | Voto inútil en ligas grandes | Opción de mayoría al crear la liga | 4 | Baja |

### BAJO

| Id | Descripción | Archivo | Causa | Consecuencia | Solución | Prioridad | Dificultad |
|---|---|---|---|---|---|---|---|
| B1 | Sin política de seguridad de contenido | `vercel.json` | No configurada | Menos defensa ante código inyectado | Añadir cabecera y probar | 3 | Baja |
| B2 | 4 avisos moderados en dependencias de desarrollo | `package.json` | Herramienta de instalación | No llega al juego | Actualizar cuando no rompa | 5 | Baja |
| B3 | 25 claves sin índice y 11 reglas mejorables | Migraciones | Aviso de Supabase | Sin efecto a este tamaño | Migración de ajuste | 5 | Baja |
| B4 | Mensaje de sombras retiradas | `showroom.ts:43` | Opción obsoleta | Solo un aviso | Cambiar una línea | 5 | Baja |
| B5 | Documentación desfasada | `docs/ligas.md` | Habla de siete coches, 55 tramos y «sin ayudas» sin matices | Confunde | Actualizar | 4 | Baja |
| B6 | Aviso de curva a 4 km | `src/pages/Race.tsx:81-92` | Se muestra a cualquier distancia | Alarma innecesaria | Ocultar a más de 400 m | 4 | Baja |
| B7 | Paquete principal de 1,4 MB | Compilación | Todo en un archivo | Primera carga algo mayor | Separar | 5 | Baja |

### ESTÉTICO

| Id | Descripción | Archivo | Causa | Consecuencia | Solución | Prioridad | Dificultad |
|---|---|---|---|---|---|---|---|
| E1 | Coches demasiado parecidos | `src/game/vehicles/body/` | Mismo sistema de formas | Menos reconocibles | Rehacer primero los 4 más usados | 3 | Alta |
| E2 | Interior común y liso. **Hecho**: tres habitáculos (moderno, de serie y clásico) con luz por las ventanas; falta que los retrovisores reflejen la carretera | `interior.ts`, `cabin.ts` | Un solo habitáculo | Cámara interior pobre | Tres variantes: clásico, N y Rally2 | 4 | Alta |
| E3 | Rocas blandas y repetidas | `src/game/world/cliffs.ts` | Pocas formas | Aspecto de plastilina | Más modelos con cortes de basalto | 3 | Media |
| E4 | Guardarraíl quemado a contraluz | Material y resplandor | Reflejo sin límite | Distrae | Limitar el brillo | 2 | Baja |
| E5 | Cámara de capó con franja oscura | `chaseCamera.ts` | Altura de la cámara | Pierde carretera | Subirla y adelantarla | 3 | Baja |
| E6 | Tercera nota pegada al reloj a 640×360 | `Race.tsx` | Falta de sitio | Lectura peor | Dos notas en pantallas pequeñas | 2 | Baja |
| E7 | Visor del garaje bajo la lista | `src/pages/Garage.tsx` | Orden de la página | No se ve el coche al elegir | Coche fijo y lista al lado | 3 | Baja |

---

## 16. Mejoras recomendadas

**Alto impacto y poco coste:** C1 con M8, A6, A7, A3, E4, E6, B6, y vibración y pantalla encendida.

**Alto impacto y coste medio:** C2, A1, M1, M3, M5, M6, A5.

**Alto impacto y coste alto:** A2, optimización de Android, E1.

**Lo que no recomiendo hacer:**

- Trazado de rayos, escaneados o más densidad de vegetación antes de medir en Android.
- Un servidor de simulación propio: cuesta dinero o mantenimiento. La comprobación entre participantes basta.
- Exigir un mínimo de 20 personas: impediría empezar.
- Coches nuevos antes de equilibrar los 16 actuales.
- Reescribir el juego. La base no lo necesita.

---

## 17. Plan de desarrollo

Se conserva el orden de fases pedido. Dentro de cada una, las tareas van por impacto, coste y dificultad. **Tres tareas de la fase 7 se adelantan a la 1** porque hoy pueden arruinar una liga en marcha, y **la medición en Android también**, porque condiciona todo lo gráfico.

| Fase | Tareas | Se da por terminada cuando |
|---|---|---|
| 1. Errores críticos y estabilidad | C1, M8, A6, A3, A7 y medir Android (parte de A4) | El ataque repetido no gana; borrar un tramo publicado falla; las pruebas corren solas; hay datos de 3 teléfonos |
| 2. Conducción y físicas | C2, M11, A1, M3, M1, M4, M2 | Los 16 coches terminan con botones; diferencia máxima de 0,5 s en seco y 1 s en mojado |
| 3. Vehículos y calidad gráfica | M6, E4, E5, E1, E2 | Capturas comparadas y sin más carga en «bajo» |
| 4. Tramos y escenarios canarios | M5, E3; tramos con saltos y tierra, si se quieren | Ninguna fachada atravesada en los 97 tramos |
| 5. Garaje, taller y daños | E7, daños visibles por pieza, animación de taller | Prueba completa en móvil |
| 6. Ligas, economía y progresión | A5, M13 | La persona mediana compra una mejora el segundo día y estrena algo cada semana |
| 7. Multijugador y seguridad | A2, M9, M10, B1 | Un tiempo inventado se detecta; consumo medido dentro de la cuota |
| 8. Audio, interfaz y animaciones | M7, M12, E6, B6 | Prueba de escucha por una persona |
| 9. Optimización Android y PC | Resto de A4, B7, B4 | 30 fotogramas estables durante 15 minutos en gama media |
| 10. Pruebas finales y despliegue | B2, B3, B5, lista del punto 20 | Todo en verde y publicación autorizada |

Cada migración y cada publicación necesitarán autorización expresa.

### Estado de la fase 1

| Tarea | Estado |
|---|---|
| C1 · Los tiempos dudosos no puntúan y una jornada cerrada se puede corregir | Hecho y probado en local. **Falta aplicar la migración `20261231001100_juego_limpio.sql`** |
| M8 · Se perdona una interrupción | Hecho y probado |
| A3 · Salida real en el servidor | Hecho y probado en local; misma migración |
| A6 · Borrar un tramo publicado falla | Hecho y probado en local; misma migración |
| A7 · Pruebas de navegador automáticas | Añadidas |
| Medir Android | La prueba está en Ajustes. **Faltan los datos de 3 teléfonos**, así que la fase no está terminada |

Orden de publicación: primero la web y después la migración. Al revés, los tiempos de quien siga con la versión anterior quedarían en revisión.

### Estado de la fase 2

Medido con el motor real, sin ayudas. «Con botones» es un conductor simulado que solo sabe pulsar o soltar, decide diez veces por segundo y tarda una décima.

| Tarea | Antes | Ahora |
|---|---|---|
| C2 · Tracción trasera con botones | Casi nunca acababan | A ritmo prudente acaban las 256 carreras de 256, los 16 coches. Al límite, 120 de 128 en menos de 100 s |
| A1 · Equilibrio entre coches | 2,7 s en seco y 6,5 s en mojado | 0,2–0,3 s en seco y 0,25 s en mojado, comprobado en tramos distintos de los usados para ajustar |
| M1 · Baches | Carretera lisa | El firme mueve ruedas y carrocería; más en arcén y tierra. Sigue siendo suave: unas centésimas de g a 72 km/h |
| M2 · Recortes | Hasta 1,2 s gratis | Cuatro ruedas fuera por el interior son 5 s en cualquier curva. De 141 cortes sancionados, ninguno gana tiempo. Quedan 11 de 441 casos con ganancias de 0,26 a 0,69 s sin sanción, por salirse fuera de la zona marcada como curva |
| M3 · Derrape en delantera y total | 1–2° al frenar girando | 6–8° en delantera y 14° en total, recuperables |
| M4 · Caída de 2 m | 22–38 g | 8–9 g |
| M11 · Vibración, pantalla encendida y sensibilidad | No había | Hecho, con opción en Ajustes. El iPhone no permite vibrar desde la web |

- **Ayudas:** siguen a cero en ligas. Lo que cambia es el coche: goma trasera más ancha en los de propulsión, pérdida de agarre más gradual y un cambio automático que ya no baila entre primera y segunda.
- **Gas con botón o tecla:** sube a fondo en medio segundo en lugar de golpe.
- **Mandos deslizantes:** volante y pedales con recorrido, opcionales. Los botones siguen siendo lo predeterminado.
- **Récords:** los tiempos medios de los coches de delantera y total cambian alrededor de un 1 % (hasta un 2,7 % en mojado), así que los guardados siguen sirviendo de referencia. Los de propulsión mejoran entre un 1 y un 22 %.
- **Antes de publicar:** comprobar que no hay ninguna liga abierta. Cambiar la física a mitad de una jornada sería injusto con quien ya corrió.
- **Falta una persona:** que cinco personas conduzcan con el móvil y digan si se siente bien.

### Estado de la fase 3

Hecha y probada en local. No se ha publicado.

| Código | Qué se ha hecho | Cómo se ha comprobado |
|---|---|---|
| M6 | El coche tiene sombra de contacto en todas las calidades y, en «bajo», también la del sol, todo en un solo dibujo que sigue al firme. Las ruedas ya no se hunden en el asfalto: se dibujaban con el bache incluido sobre una carretera lisa | Capturas antes y después en «bajo», «medio» y «alto», de día, nublado y al atardecer |
| E4 | Guardarraíl con acero galvanizado mate y más oscuro | Tres puntos de Valleseco–Artenara al amanecer. En ninguno de ellos se quemaba ya antes; la mejora es pequeña |
| E5 | La cámara de capó sube y se adelanta: se ve el morro y nada del interior | Los 16 coches, uno a uno |
| E1 | Los **16** coches (se pedían 4) tienen costado propio: líneas de carrocería con arista, nervios de capó, paragolpes con escalón, aletas redondas o cuadradas y molduras. Las bocas del frontal están abiertas, con rejilla detrás. Ocho dibujos de llanta en vez de tres. Matrícula en placa aparte. Sombras y fotos del garaje rehechas | `tests/bodies.test.ts` (49 pruebas): mallas sanas, ningún costado repetido y peso máximo en calidad baja |

Carga en «bajo», mismo punto y misma cámara: de 293 a **265** dibujos y de 317.000 a **309.000** triángulos. Las piezas fijas del coche se juntan ahora por material.

Lo que sigue igual: la altura del techo y la posición del parabrisas son muy parecidas entre los compactos. La oclusión ambiental de pantalla en «alto» no se ha añadido: la sombra de contacto y la horneada ya cubren lo que pedía M6, y costaría fluidez.

### Estado de la fase 4

Hecha y probada en local. No se ha publicado.

| Código | Qué se ha hecho | Cómo se ha comprobado |
|---|---|---|
| M5 | Era mucho peor de lo que decía la auditoría: de las 38.759 casas a menos de 90 m de la carretera, **36.842 tenían la planta baja enterrada** más de medio metro y la mitad, casi dos metros. Ahora cada fachada arranca en el suelo que pisa: la de abajo enseña una planta más y los edificios largos bajan escalonados | `tests/houses.test.ts` recorre todas las casas de los 61 tramos (de ellos salen los 97 cortos) metro a metro: ninguna puerta ni ventana tapada |
| E3 | Dos riscos nuevos (lajas dentadas y columnas de basalto) y dos peñascos más. Cada tipo de roca dura 85 m de ladera, en vez de cambiar a cada paso; en malpaís y costa hay más columnas | Capturas en seis puntos de cinco tramos |

- **La física no cambia.** El terreno no se ha tocado: los 61 tramos se terminan igual que antes.
- **Carga en «bajo»:** entre 0 y 3 dibujos más, según el punto; prácticamente igual.
- **Descarga:** unos 0,6 MB más por las rocas.
- **No se ha hecho:** tramos de tierra y saltos, que el plan dejaba como opcionales.

### Estado de la fase 5

Hecha y probada en local. Sin publicar.

| Punto | Qué había | Qué hay ahora | Comprobado |
|---|---|---|---|
| E7 · Garaje | El coche quedaba debajo de la lista de 16 y desaparecía al bajar a pintarlo | El coche se queda fijo a la vista: arriba en vertical, al lado en apaisado y en ordenador. Se gira con el dedo. Nombre y favorito, siempre con él | 390×844, 844×390 y 1280×720, sin desbordes |
| Daños por pieza | Solo chapa hundida, igual para casi todo | Cada una de las diez piezas cambia algo: parabrisas estrellado, faros rotos, rueda caída o torcida, goma sin aire, discos quemados, escape y labio descolgados, retrovisor perdido. Los arañazos ya no son cuadrados y los faros se hunden con su chapa | `tests/wreck.test.ts`: las diez se notan, reparar deja el coche como salió y un roce leve no tuerce nada |
| Charcos | No había | Refrigerante y aceite en el suelo del taller si el radiador, el motor o la caja pierden | Prueba y capturas |
| Taller | Dos mecánicos junto a un coche quieto | El coche sube a borriquetas, se sueltan las ruedas que tocan y quedan en el suelo con el disco a la vista; chispas al enderezar chapa; al terminar se monta y baja | Secuencia completa en capturas. Con «reducir movimiento» se salta la animación |

Todo es visual: la física de los daños no cambia, ni los tiempos.

Límites: la prueba en móvil se ha hecho en un navegador con pantalla y dedos de móvil simulados, no en un teléfono real. Las ruedas se sueltan solo en el lado de los mecánicos.

### Estado de la fase 6

Hecha y probada en local. Sin publicar y **sin aplicar a la base real**: necesita la migración `20261231001200_premios_para_todos`.

| Punto | Qué había | Qué hay ahora | Comprobado |
|---|---|---|---|
| A5 · Premios | Cinco puestos con premio y 25 créditos para el resto | Diez puestos con premio y 75 créditos para todos los demás, más los 25 de las tres vueltas | Simulación de 20 pilotos en la base local: tras **un** día completo hasta el último tiene 100 créditos, lo que cuesta una mejora, y la compra el segundo día. Mediana: 140 |
| A5 · Objetivos | No había | Tres al día que no dependen del puesto: vuelta limpia, coche entero y quedar más cerca del líder que la última vez. 20 créditos cada uno. Los decide el servidor | `80_premios.sql`; en 14 días, los 20 pilotos logran el de progreso alguna vez |
| A5 · Estrenar | Tres detalles, todos de pago | Cinco piezas nuevas que se ganan con 3, 8, 13, 18 y 24 jornadas completas: parrilla de focos, pinzas amarillas, banderín canario, capó antirreflejos y parasol tricolor. También se consiguen fuera de las ligas con logros | En la simulación, una la primera semana y dos más la segunda |
| M13 · Votación | Un ausente bloqueaba el adelanto | Al crear la liga se elige: unanimidad (como siempre) o mayoría | Base y navegador |

Decisiones que conviene conocer:

- **Mayoría tiene un precio:** quien no haya corrido pierde ese día. Por eso no se puede adelantar antes del mediodía de Madrid ni con alguien en el tramo, y la opción de serie sigue siendo la unanimidad.
- **Las ligas ya creadas no cambian de reglas.** Las nuevas llevan los premios que se ven en la pantalla de creación, y se pueden editar antes de crear.
- **Corregir un tiempo** de una jornada cerrada rehace también los objetivos de las siguientes.
- **No resuelto:** los puntos de la general siguen siendo cero del 11.º en adelante; ahí solo desempatan victorias, jornadas corridas y suma de tiempos. Se puede alargar la lista al crear la liga.

### Estado de la fase 7

Hecha y probada en local; sin publicar y sin tocar la base de datos real.

| Punto | Qué se ha hecho | Cómo se ha comprobado |
|---|---|---|
| A2 · tiempos inventados | Cada vuelta de liga guarda los mandos paso a paso (`src/game/replay/inputs.ts`). El dispositivo de quien mira la clasificación vuelve a correr los cinco mejores y los dudosos con las condiciones que dice el servidor y compara el tiempo. A quien administra se le hace solo al abrir una jornada cerrada; los demás tienen un botón | `tests/rerun.test.ts`: cuadra el honrado; no cuadran el rebajado 0,2 s, el que se quita la penalización, el que corre con más motor ni el que sale con el coche sano. En el navegador, una carrera entera repetida da el mismo tiempo |
| M9 · altas sin invitación | Diez al día por origen y 200 en total (antes, 60 para todo el mundo). De la dirección solo se guarda un resumen con una sal diaria | `supabase/tests/20_cuentas.sql` |
| M10 · sondeo | La pantalla de la liga pregunta cada 20 s por un resumen de 32 bytes y solo descarga si cambia. El chat hace lo mismo | Con 20 pilotos la pantalla pesa 48,6 kB sin comprimir: eran unos 8,8 MB por hora abierta. En el navegador, 45 s sin novedades solo piden el resumen, y un tiempo nuevo aparece solo |
| B1 · cabecera de seguridad | `Content-Security-Policy` y `Permissions-Policy` en `vercel.json` | La prueba de humo se sirve con las mismas cabeceras y exige cero errores de consola |

Límites que conviene saber:

- **No hay protección absoluta.** Un programa que conduzca solo deja una grabación verdadera, y cuadra. Lo que se caza es el tiempo inventado y el coche retocado.
- El veredicto es un aviso: no cambia puestos por su cuenta. Decide quien administra.
- El margen es de 0,05 s. Con redondeos simulados de otro navegador salen idénticas 96 de 96 repeticiones, pero **no se ha probado entre un iPhone y un Android de verdad**. Por eso solo avisa.
- Una vuelta corrida con otra versión de la física no se puede comprobar y se dice. `PHYSICS` se sube al tocar la física; una prueba avisa si se olvida.
- Solo cubre las ligas. Los campeonatos por salas siguen con las comprobaciones de antes.
- La grabación ocupa unos 13 kB por vuelta de 45 s y se borra al mes, con la repetición.
- El límite por origen depende de la dirección que entregue Supabase a la función; se podrá confirmar solo al desplegarla. Si no llega ninguna, todas las altas comparten el tope de diez: hay que mirarlo el primer día.

### Estado de la fase 8

Hecha y probada en local; sin publicar.

| Punto | Qué se ha hecho | Cómo se ha comprobado |
|---|---|---|
| M7 · el coche suena a lo que le pasa | Siete capas nuevas en `audioEngine.ts`: explosiones que fallan, piñones, pastillas, golpes de suspensión, goma tocada, vapor y chapa suelta. Suenan a partir del 15 % de desgaste de cada pieza | Mezcla calculada sin altavoz, pieza a pieza al 80 %: al levantar el pie suben entre 4 y 11 dB en su franja y el pico queda en 0,79 (no satura). A fondo las tapa el motor, salvo los piñones |
| M12 · teclas, mando y volante | Pantalla «Teclas, mando y volante» en Ajustes. Se asigna pulsando o moviendo; admite pedales en otro aparato y pedales que descansan en un extremo; los volantes responden en línea recta. Esc siempre es pausa | `tests/controls.test.ts` y `PARTE=mandos` de la prueba de humo, con un volante simulado: se asigna, se acelera y se frena en carrera |
| E6 · tercera nota | Por debajo de 720 px de ancho se ven dos | A 640×360 quedan 24 px libres hasta el reloj |
| B6 · aviso lejano | Las notas a más de 400 m no se enseñan | Prueba de humo |

**No está cerrada del todo.** El criterio pide que lo escuche una persona, y eso no se ha hecho: las medidas dicen que se oye, no que guste. Tampoco se ha probado con un volante de verdad.

### Estado de la fase 9

Hecha y probada en local; sin publicar.

| Punto | Qué se ha hecho | Resultado medido |
|---|---|---|
| A4 · órdenes de dibujo | El terreno lejano eran unas 150 losas sueltas: ahora es una sola orden. El cercano va de cuatro en cuatro; arcenes, carteles, postes, mojones, arcos y tuercas de las ruedas se juntan | Fotograma entero en «bajo», en cinco vistas fijas: 598 → 306, 425 → 172, 303 → 142 (misma vista). En «medio», 666 → 413. Triángulos: entre un 2 y un 8 % más |
| B7 · primera carga | El menú ya no espera al motor 3D, que llega después con el coche; el mapa se carga al abrirlo. Las bibliotecas van en archivos propios: una versión nueva no obliga a bajarlas otra vez | Con red de 4 Mb/s y procesador cuatro veces más lento, el menú se puede usar a los 1,5 s en vez de a los 3,6 |
| B4 · sombras | Opción retirada cambiada por la vigente | Sin aviso |

**La imagen es la misma.** Siete vistas comparadas píxel a píxel, antes y después (bajo, medio, alto y noche): como mucho cambia un 0,1 % de los píxeles, y de forma casi imperceptible.

**Memoria:** tras nueve carreras seguidas entrando y saliendo se queda en 167 MB desde la tercera; no crece.

**No está cerrada.** El criterio son 30 fotogramas estables durante 15 minutos en un teléfono de gama media, y aquí no hay ninguno. Menos órdenes de dibujo descargan el procesador del teléfono, pero cuánto se gana solo lo dice la medición de 15 minutos de Ajustes en un teléfono real.

### Estado de la fase 10

Lo que se puede hacer sin publicar está hecho y probado en local. **Publicar necesita autorización aparte.**

| Punto | Qué se ha hecho | Comprobado |
|---|---|---|
| B2 · dependencias | `glob` forzado a su versión corregida. Cero avisos | La lista de archivos para jugar sin conexión es la misma, 303. La primera comparación sacó a la luz un patrón ambiguo que dejaba fuera tres; corregido |
| B3 · base de datos | Migración `20261231001400_ajustes_de_velocidad`: 14 índices y las 11 reglas preguntan quién llama una vez por consulta | Todas las pruebas de permisos corren con las reglas nuevas, y `supabase/tests/95_ajustes.sql` |
| B5 · documentación | `docs/ligas.md` y `README.md` al día; las tres redes de seguridad que siguen activas «sin ayudas», explicadas | Lectura |

No se ha hecho a propósito: once claves que apuntan al catálogo de coches y tramos siguen sin índice (el catálogo no se borra y cada índice encarece guardar un tiempo), y dos tablas conservan dos reglas de lectura que se solapan (no dan acceso de más y tocarlas aporta menos que el riesgo).

Liga completa en navegador: enlace, gestión, revisión, carrera, abandono, administración, avisos e idioma, 8 de 8.

**Un fallo sin explicar.** La prueba de escritorio se quedó una vez sin arrancar el tramo sin conexión. No se ha repetido en 21 arranques dedicados ni en otras cuatro pasadas completas, con la máquina cargada, así que no se conoce la causa. Si vuelve a ocurrir, la prueba ya guarda lo que había en pantalla.

#### Para publicar, en este orden

1. Comprobar, solo leyendo, que no hay ninguna liga en juego: cambia la física. El 1 de enero de 2027 había dos abiertas, con tres intentos corridos en total.
2. Publicar la web.
3. Aplicar `20261231001100`, `…1200`, `…1300` y `…1400`. Después de la web: al revés, los tiempos de quien siga con la versión anterior irían a revisión.
4. Volver a desplegar la función `cuentas`.
5. Mirar el primer día que las altas lleguen con orígenes distintos.

#### Lo que sigue abierto y necesita personas o equipos reales

| Fase | Falta |
|---|---|
| 1 y 9 | Medición de 15 minutos en tres teléfonos |
| 2 | Cinco personas conduciendo con botones |
| 5 | Garaje y taller en un teléfono real |
| 7 | La misma grabación repetida en un iPhone y un Android |
| 8 | Escuchar el coche averiado; probar un mando y un volante |

---

## 18. Estimación de dificultad

| Fase | Dificultad | Riesgo de romper algo | Necesita a una persona |
|---|---|---|---|
| 1 | Baja-media | Medio: toca la base de datos | Sí: medir en teléfonos |
| 2 | Media | **Alto: cambia todos los tiempos** | Sí: conducir y opinar |
| 3 | Alta | Medio | Sí: juicio visual |
| 4 | Media | Medio: puede cambiar choques | Poco |
| 5 | Media | Bajo | Poco |
| 6 | Media | Medio | Sí: decidir premios |
| 7 | Alta | Medio | Dos dispositivos distintos |
| 8 | Media | Bajo | Sí: escuchar |
| 9 | Alta | Medio | Sí: teléfonos |
| 10 | Baja | Bajo | Sí: autorizar |

---

## 19. Riesgos técnicos

| Riesgo | Probabilidad | Efecto | Cómo reducirlo |
|---|---|---|---|
| Cambiar la física invalida récords y ligas en curso | Segura en la fase 2 | Alto | Versión de física; las ligas abiertas terminan con la suya |
| Android no llega a 30 fotogramas | Media | Alto | Medir antes de añadir gráficos |
| Dos dispositivos simulan distinto | Media | Medio | Comparar con tolerancia y solo avisar al principio |
| Supabase gratuito pausa el proyecto tras una semana sin uso | Baja con liga activa | Medio | Una liga abierta lo evita |
| Superar la cuota gratuita de tráfico | Media con 50 personas | Alto | M10 |
| Una sola persona mantiene todo | Alta | Medio | Pruebas automáticas y documentación |
| Nombres y siluetas parecidos a marcas reales | Baja mientras sea privado | Medio si se hace público | No publicarlo en tiendas sin revisarlo |

---

## 20. Pruebas que deben realizarse

### Ya ejecutadas en esta auditoría

| Prueba | Resultado |
|---|---|
| Tipos, reglas de estilo y compilación de producción | ✅ Sin errores |
| Pruebas de unidad y de física | ✅ 812 de 812 |
| Los 61 tramos completos | ✅ 61 de 61 |
| Base de datos y simultaneidad | ✅ Superadas |
| Navegador: móvil, escritorio, subida y versión | ✅ 33 de 33 comprobaciones |
| Liga completa en navegador: enlace, gestión, carrera, abandono, administración y avisos | ✅ 6 de 6 partes |
| Ataques, 50 personas, atajos, equilibrio, economía y banco de coches | Resultados en este informe |
| Avisos de Supabase en producción, solo lectura | Revisados |

### Pendientes, con una persona o un equipo real

1. Tres teléfonos Android (gama baja, media y alta): fotogramas, temperatura y batería en 15 minutos seguidos.
2. Cinco personas corriendo con botones, sin ayudas, con un coche de cada tracción.
3. Notificación recibida con el juego cerrado.
4. Llamada entrante durante un intento oficial.
5. Mando de Xbox, mando de PlayStation y un volante.
6. Firefox, Edge y Safari.
7. Escucha de los 16 motores con auriculares y con el altavoz del móvil.
8. Liga real de tres días con al menos cinco personas.
9. Consumo de tráfico real en Supabase durante esa liga.
10. La misma grabación de mandos simulada en dos teléfonos y un PC.

### Para añadir como pruebas automáticas

- Equilibrio de coches **sin ayudas**, en seco y mojado.
- Un tiempo en revisión no puntúa ni cobra.
- Un tramo publicado no se puede borrar.
- Ninguna casa atravesada por el terreno.
- Los recortes no ganan más de 0,2 s.
