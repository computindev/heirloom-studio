# Validación local de Heirloom Studio

Entorno de referencia con Node 24, SQLite local, Chromium, FFmpeg 7.1.5 y FFprobe. Los tests crean clips y audio de prueba. La portada y los proyectos de demostración se generan con imágenes locales y audio sintético.

## Evidencias

- **Edición manual.** En Playwright se importan dos clips válidos, uno vertical sin pista y otro con sonido, junto con un archivo corrupto y otro demasiado corto. Se espera el primer render, se abre el catálogo, se edita el primer corte y se cierra la página. La página nueva recupera el MP4 de 165 frames. La medición del archivo fue de −14,06 LUFS integrados y −11,27 dBTP. Se verificaron la duración en Chromium y los rangos HTTP válidos e inválidos.
- **Automatización.** La integración local procesa 10 vídeos válidos y dos descartes. Al pasar de 200 a 198 frames se conserva el historial de consumo. Se usaron respuestas sintéticas para descripción, segmentos y propuesta editorial. La prueba del SDK sustituye el transporte de red, emula un 429 y comprueba consentimiento, caché y separación de datos entre indexador y Director.
- **Motores.** Se probó el binario Linux x64 de Bloodshot 0.1.1 con bibliotecas compartidas aisladas de FFmpeg 8.1. La comparación abarca los frames 0, 30, 59, 60, 90, 119, 120, 150 y 179. Los tests comparan el error absoluto medio de los canales RGB a 64 × 36 con umbrales de 8 entre exportaciones y 10 entre muestra y película. También comprueban duración y LUFS. En este entorno el proyecto Bloodshot utiliza internamente FFmpeg. El test falla si el adaptador retrocede al motor base.
- **Persistencia.** Se verifica idempotencia de órdenes, sustitución de trabajo, conflictos de revisión, expiración de reserva y protección frente a publicaciones tardías. El informe de revisión y las miniaturas se sirven por ID, sin entregar una ruta de sistema al reproductor.

## Grado de validación

No se enviaron imágenes ni audios personales. No se verificó una llamada facturable a Gemini. Antes de un piloto conviene probar clips reales de los teléfonos de destino, especialmente HEVC, material de frecuencia variable, luces bajas, risas y voz superpuestas. El tratamiento HDR actual es exclusión con diagnóstico. No se ha medido la satisfacción de usuarios ni la hipótesis de tres correcciones o menos.

## Fase 2 · validación del flujo automático

La primera comprobación fue el recorrido manual anterior, con la recuperación del archivo de 165 frames en una pestaña nueva. Se mantuvo el proyecto de desarrollo separado de las bases temporales de las pruebas.

### Qué se prueba con respuestas locales

- `tests/index-retry.test.ts` usa el SDK de Google con transporte interceptado. De dos fuentes, una devuelve un intervalo de voz de 9999 frames. Se conserva el análisis de la otra y se rechaza reintentar un clip ya resuelto. Tras recuperar el audio, la primera propuesta usa un ID inventado. El siguiente intento repite solo la dirección. En total se reciben dos respuestas de audio, dos de visión y dos de dirección, con una tarifa de prueba de 8 millonésimas de USD por respuesta. Actualizar el catálogo mantiene esas seis solicitudes. La validación semántica ocurre antes de escribir la caché.
- `tests/automatic.test.ts` procesa diez fuentes válidas, una corrupta y una demasiado corta. Inyecta una alerta de desenfoque para comprobar una única corrección de seis frames y su registro antes y después. La edición reduce la duración de 200 a 198 frames. Se comprueba que no se desplazan los otros nueve cortes, que cambian los bytes del MP4 y que se conservan catálogo y consumo. La prueba de navegador usa la medición de desenfoque real de FFmpeg.
- `tests/provider.test.ts` intercepta el transporte para verificar consentimiento, una respuesta HTTP 429, separación de las entradas al Director y caché. Las pruebas con respuestas grabadas no acreditan la calidad de reconocimiento, transcripción ni selección editorial de un modelo real.

### Verificación con Gemini

No había clave de Gemini configurada en este entorno. La prueba de red de `tests/gemini.test.ts` queda separada y requiere activación expresa. Los pasos y los posibles costes se explican en [el README](../README.md#probar-la-fase-2). Ninguna prueba de esta ejecución envió vídeos personales al proveedor.

### Ejecución local final

Con Node 24 y FFmpeg, pasaron `pnpm check:media`, `pnpm typecheck`, `pnpm test` (24 pruebas), `pnpm test:integration` (5 pruebas con Bloodshot 0.1.1 habilitado para la regresión existente), `pnpm test:e2e` (2 recorridos de Chromium) y `pnpm build`. La prueba opcional de red se omitió. Se probó además la interrupción de FFmpeg durante una decodificación y la recuperación tras acortar un objetivo que excedía la pista.

El recorrido automático de `tests/local.spec.ts` abrió las cinco rutas. De once vídeos sintéticos se aceptaron diez, incluidos un H.264 con giro de 90°, un HEVC y un archivo VFR. El undécimo se excluyó por su etiqueta HDR PQ. Se abrió el proxy desde el evento simulado de risa a 0,90 s. La prueba esperó al primer MP4 verificado antes de quitar 15 frames del primer corte. Recargó la vista previa, saltó al segundo 5 y descargó la segunda revisión.

| Medición del worker | Borrador | Tras una corrección |
|---|---:|---:|
| Motor efectivo | FFmpeg | FFmpeg |
| Frames a 30 fps | 300 | 285 |
| Duración | 10 s | 9,5 s |
| LUFS integrados | −14,03 | −14,04 |
| Pico real | −12,82 dBTP | −12,82 dBTP |
| Tiempo del intento en este entorno | 55,71 s | 9,85 s |
| Respuestas simuladas acumuladas | 12 | 12 |

Se compararon ambos catálogos y el historial de uso completo. Coincidieron y la segunda ejecución omitió la indexación. FFprobe confirmó H.264 de 1920 × 1080 y AAC estéreo a 48 kHz. El SHA-256 de la descarga coincidió con el control final de la segunda revisión (`e697620c73f01b35c24632c5021d8b13d98b9837dae3b0193a08c72175c47113`). Los tiempos dependen del equipo y de la carga. Las pruebas usan señales de audio sintéticas y no evalúan la calidad artística.
