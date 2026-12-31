# Validación local de Heirloom Studio

Entorno de referencia con Node 24, SQLite local, Chromium, FFmpeg 7.1.5 y FFprobe. Los tests crean clips y audio de prueba. La portada y los proyectos de demostración se generan con imágenes locales y audio sintético.

## Evidencias

- **Edición manual.** En Playwright se importan dos clips válidos, uno vertical sin pista y otro con sonido, junto con un archivo corrupto y otro demasiado corto. Se espera el primer render, se abre el catálogo, se edita el primer corte y se cierra la página. La página nueva recupera el MP4 de 165 frames. La medición del archivo fue de −14,06 LUFS integrados y −11,27 dBTP. Se verificaron la duración en Chromium y los rangos HTTP válidos e inválidos.
- **Automatización.** La integración local procesa 10 vídeos válidos y dos descartes. Al pasar de 200 a 198 frames se conserva el historial de consumo. Se usaron respuestas sintéticas para descripción, segmentos y propuesta editorial. La prueba del SDK sustituye el transporte de red, emula un 429 y comprueba consentimiento, caché y separación de datos entre indexador y Director.
- **Motores en la prueba inicial.** Se probó el binario Linux x64 de Bloodshot 0.1.1 con bibliotecas compartidas aisladas de FFmpeg 8.1. La comparación abarca los frames 0, 30, 59, 60, 90, 119, 120, 150 y 179. Los tests comparan el error absoluto medio de los canales RGB a 64 × 36 con umbrales de 8 entre exportaciones y 10 entre muestra y película. También comprueban duración y LUFS. En este entorno el proyecto Bloodshot utiliza internamente FFmpeg. El test falla si el adaptador retrocede al motor base.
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

## Fase 3 · Segundo motor

### Prueba local con los dos binarios

Se ejecutó `pnpm test:engines` con FFmpeg 7.1.5 y Bloodshot 0.1.1 en Linux x64, con bibliotecas de FFmpeg 8.1 aisladas para Bloodshot. La CLI validó el proyecto y devolvió una revisión para contrastar las muestras y la película. En este flujo se emplean los comandos de proyecto de la versión publicada. No hace falta generar un ejecutable por vídeo. Bloodshot informó de que su backend era FFmpeg. El adaptador completó el proceso sin activar la recuperación. Esta prueba cubre la integración con la CLI en Linux y no acredita otros backends.

- **Montaje de prueba.** Tres cortes de 53, 69 y 58 fotogramas, con entradas distintas de cero, una fuente rotada 90° y mezcla externa. Se comprueban los fotogramas a ambos lados de los cortes y nueve muestras por motor. Se compara cada uno de los 180 fotogramas decodificados a 64 × 36. El error absoluto medio RGB por fotograma debe quedar por debajo de 8 sobre 255 entre películas y por debajo de 10 entre cada muestra y su fotograma. El PCM estéreo decodificado a 48 kHz coincidió byte a byte. El máximo error medio entre películas fue 0,105 y los máximos para las muestras fueron 1,086 con FFmpeg y 7,959 con Bloodshot.
- **Lago di Braies.** En una copia aislada, el primer intento con vídeos derivados de fotos de rango completo produjo `yuvj420p` y el control técnico lo rechazó. Tras convertir a rango de vídeo durante la ingesta, las dos exportaciones de la misma edición pasaron la verificación de H.264, 1920 × 1080, 30 fps, 180 frames y AAC estéreo. El máximo error medio por fotograma fue 0,526 sobre 255. El PCM coincidió íntegramente. Ambos MP4 midieron −14,04 LUFS y −7,88 dBTP.
- **Navegador.** Con Bloodshot activado, Chromium creó el proyecto, acortó un corte y seleccionó el segundo motor. Al recargar, la vista previa conservó la versión 0.1.1, el backend y los 165 fotogramas. En el CI sin binario se comprueba el selector deshabilitado.

### Pruebas de recuperación

Las capas de prueba provocan fallos al generar una muestra, al renderizar y al fallar ambos motores. Verifican limpieza de temporales, repetición de muestras y conservación de ambos motivos. También comprueban que la interrupción, los errores de almacenamiento, la edición inválida y el rechazo de QA no disparan el segundo motor. La integración usa FFmpeg real para verificar que se conserva el resultado publicado al volver a ejecutar solo QA.

FFmpeg sigue siendo el motor predeterminado. La prueba opcional contra Gemini sigue pendiente por falta de credenciales. Las comprobaciones de IA sin red se describen en la fase 2.

## Zapallar · validaciones posteriores a la fase 3

El diagnóstico en Apple Silicon de la versión anterior dejó 11 fuentes HDR fuera. La prueba de 434,7 s utilizó copias SDR sin audio de cámara. La nueva prueba de referencia se ejecutó con `pnpm qa:zapallar --synthetic` en Linux con FFmpeg 7.1.5 y Bloodshot 0.1.1. Incluyó 11 HEVC HLG de 10 bits y un SDR, 7 rotados y 5 horizontales. No se emplearon originales familiares.

| Salida | Primera medición | Repetición |
|---|---:|---:|
| Bloodshot, backend FFmpeg | 82,808 s con importación | 4,375 s |
| FFmpeg directo | 24,430 s con catálogo ya preparado | 2,490 s |

La edición mantuvo 900 fotogramas y las repeticiones reutilizaron los 36 encuadres y cada MP4. En otra prueba de tres clips se registraron nueve llamadas a `project still` y una a `project render` en la primera salida de Bloodshot. Su repetición solo consultó versión y validación. Los tiempos no son una comparación de hardware ni un resultado del Mac.

Una prueba adicional de 90 fotogramas con dos vídeos HLG y una foto pasó con ambos motores a 1080 × 1920 y 3840 × 2160. Playwright cubre importación de archivos, propuesta de escena y comparación de versiones en vertical. Las pruebas de IA usan el adaptador local o el SDK con transporte simulado. Siguen pendientes APAC de iPhone con pista AAC, VideoToolbox físico, valoración creativa, prueba del lanzador en el escritorio del usuario y Gemini con autorización específica.

## Director familiar y paquete macOS

La prueba mixta con `pnpm qa:zapallar --synthetic --album` en Linux incorporó 142 JPEG y doce vídeos, once HLG y siete verticales. La película de 900 fotogramas usó ocho fotos y los doce vídeos. Bloodshot tardó 337,2 s incluyendo 287,9 s de preparación. FFmpeg directo tardó 44,7 s con el catálogo preparado. Las repeticiones duraron 4,3 y 2,5 s respectivamente. Fue una prueba funcional bajo carga concurrente. Las huellas y los controles de audio y vídeo pasaron en los cuatro casos. Las pruebas del adaptador con Bloodshot 0.1.1 también comparan los fotogramas aislados con el resultado final sin acabado.

El ensayo gráfico compara las seis fuentes de paisaje de demostración durante doce segundos. La revisión por muestras motivó un crédito con mayor contraste y una selección cronológica que incluye el final del álbum. No se atribuye una puntuación emocional a una demostración técnica. La [rúbrica](aceptacion-familiar.md) separa esos criterios del ensayo automático.

El trabajo macOS compila Swift, verifica la firma ad hoc de la app, crea y monta el DMG y prueba el runtime extraído. Sigue siendo necesaria una sesión de escritorio real para validar Fotos, los permisos del sistema y la reproducción con el material original.

## Preparación selectiva de fotos

El ensayo inicial de doce vídeos de laboratorio en Linux tras aislar los encuadres tardó 71,0 s con Bloodshot y 3,4 s al repetir. El ensayo mixto es una carga distinta. Guardamos por cada foto un fotograma normalizado sin pérdidas en FFV1, una previsualización de 4 segundos a 1 fps y las muestras de catálogo. Solo se prepara un MOV de 120 fotogramas a 30 fps para las fotos que entran en el montaje. La copia FFV1 puede ocupar más espacio que el H.264 de una foto estática. El objetivo es reducir la espera.

En una prueba intermedia bajo carga, el primer montaje del álbum sintético pasó de 337,2 s a 142,5 s. El catálogo y la preparación de las fotos elegidas consumieron 75,3 s y 5,6 s respectivamente. El resultado es orientativo. `pnpm qa:zapallar --synthetic --album` verifica además la disponibilidad de previsualizaciones y la existencia de MOV para las fotos utilizadas. La prueba de integración elimina una copia temporal de una fotografía inicialmente descartada y la añade a la siguiente versión para comprobar que el proyecto conserva los datos necesarios.
