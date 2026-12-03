# finpipe — vídeos de datos financieros, gratis y con revisión humana

Pipeline en Python para producir vídeos explicativos de finanzas (datos públicos → guion → voz → gráficos → MP4 con subtítulos, miniatura y metadatos). Coste: **0 €** además de la suscripción Claude Pro.

![Fotogramas](docs/screens/video_frames.png)

## Qué hace (y qué no)

| Fase | Cómo | Estado |
|---|---|---|
| Datos | Banco Mundial y BCE/Frankfurter, sin API key (`finpipe/data.py`) | Parsers con tests; la descarga real **no se pudo probar en el sandbox** (red restringida) |
| Cifras | Calculadas por código (`facts.py`), nunca por el LLM | Probado |
| Guion | `claude -p` (CLI de Claude Code, cubierto por Pro) o escrito a mano | Probado: `scripts/inflacion_espana.claude.json` lo generó el CLI y pasó la validación |
| Verificación | Todo número de la narración debe salir de las cifras calculadas (`numcheck.py`); frases prohibidas ("garantizado", "compra ya"…) | Probado |
| Voz | `espeak` (solo pruebas), `piper` (local, recomendado), `edge` (online, no oficial) | `espeak` probado; `piper` y `edge` **sin probar** |
| Vídeo | Matplotlib + FFmpeg, 1080p, subtítulos quemados + `.srt` | Probado |
| Subida | YouTube Data API v3 (`upload.py`) | **Sin probar** contra la API real |

## Uso

```bash
pip install -r requirements.txt           # + FFmpeg y, para pruebas, espeak-ng
python -m pytest -q tests

# 1) Guion con Claude Code (usa tu cupo de Pro) -> scripts/<id>.json
python -m finpipe script topics/inflacion_espana.json
# 2) Construir el vídeo (datos reales; --sample usa datos de ejemplo con marca de agua)
PIPER_MODEL=/ruta/es_ES-davefx-medium.onnx python -m finpipe build topics/inflacion_espana.json --tts piper
# 3) Revisar output/<id>/review.md (checklist + trazabilidad de cada cifra) y ver el vídeo
python -m finpipe approve output/inflacion_espana
# 4) Subir (privado por defecto)
python -m finpipe upload output/inflacion_espana --publish-at 2026-12-10T17:00:00Z
```

Un tema nuevo es un JSON en `topics/` (ángulo + series de datos). Cambia `channel` por el nombre de tu canal.

## Salvaguardas incluidas

- **Datos de ejemplo no publicables:** con `--sample` el vídeo lleva marca de agua y `approve`/`upload` se niegan.
- **Cifras trazables:** si el guion cita un número que no sale de los datos, la construcción falla.
- **Puerta humana:** `upload` exige `APPROVED`, que solo crea `finpipe approve`.
- **Aviso legal automático** al final del vídeo y en la descripción; la subida declara contenido sintético.

## Límites que conviene conocer

- **YouTube bloquea en privado los vídeos subidos por API desde proyectos sin auditar.** La auditoría es gratuita pero hay que solicitarla. Hasta entonces, sube a privado y publica desde Studio, o sube el MP4 a mano.
- Cuota gratuita de la API: ~6 subidas al día.
- Los límites de Claude Pro acotan cuántos guiones puedes generar; revisa los términos de uso antes de automatizar `claude -p` con un cron.
- **Monetización:** que sea gratis y automático no la garantiza. La política de contenido inauténtico penaliza lo plantillado y sin aportación propia. La revisión humana y un ángulo propio son lo que sostiene el canal.
- Los datos de `fixtures/` son aproximados y solo sirven para probar el diseño.

## Siguientes pasos razonables

Animar el trazo de los gráficos, plantillas de más tipos de datos (tipos de cambio, hipotecas, bolsa), un calendario de temas, y un workflow de GitHub Actions para generar el borrador cada semana.
