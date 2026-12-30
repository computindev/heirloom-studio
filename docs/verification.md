# Validación local de Heirloom Studio

Entorno de referencia con Node 24, SQLite local, Chromium, FFmpeg 7.1.5 y FFprobe. Los tests crean clips y audio de prueba. La portada y los proyectos de demostración se generan con imágenes locales y audio sintético.

## Evidencias

- **Edición manual.** En Playwright se importan dos clips válidos, uno vertical sin pista y otro con sonido, junto con un archivo corrupto y otro demasiado corto. Se espera el primer render, se abre el catálogo, se edita el primer corte y se cierra la página. La página nueva recupera el MP4 de 165 frames. La medición del archivo fue de −14,06 LUFS integrados y −11,27 dBTP. Se verificaron la duración en Chromium y los rangos HTTP válidos e inválidos.
- **Automatización.** La integración local procesa 10 vídeos válidos y dos descartes. Al pasar de 200 a 198 frames se conserva el historial de consumo. Se usaron respuestas sintéticas para descripción, segmentos y propuesta editorial. La prueba del SDK sustituye el transporte de red, emula un 429 y comprueba consentimiento, caché y separación de datos entre indexador y Director.
- **Motores.** Se probó el binario Linux x64 de Bloodshot 0.1.1 con bibliotecas compartidas aisladas de FFmpeg 8.1. La comparación abarca los frames 0, 30, 59, 60, 90, 119, 120, 150 y 179. Los tests comparan el error absoluto medio de los canales RGB a 64 × 36 con umbrales de 8 entre exportaciones y 10 entre muestra y película. También comprueban duración y LUFS. En este entorno el proyecto Bloodshot utiliza internamente FFmpeg. El test falla si el adaptador retrocede al motor base.
- **Persistencia.** Se verifica idempotencia de órdenes, sustitución de trabajo, conflictos de revisión, expiración de reserva y protección frente a publicaciones tardías. El informe de revisión y las miniaturas se sirven por ID, sin entregar una ruta de sistema al reproductor.

## Grado de validación

No se enviaron imágenes ni audios personales. No se verificó una llamada facturable a Gemini. Antes de un piloto conviene probar clips reales de los teléfonos de destino, especialmente HEVC, material de frecuencia variable, luces bajas, risas y voz superpuestas. El tratamiento HDR actual es exclusión con diagnóstico. No se ha medido la satisfacción de usuarios ni la hipótesis de tres correcciones o menos.
