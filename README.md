# Heirloom Studio

Editor local para armar películas familiares en tres actos. El servidor TanStack Start y el worker de Effect son procesos distintos. Pueden trabajar con el navegador cerrado. Las rutas se resuelven en el equipo que ejecuta Node.

## Inicio

Usa Node 24, pnpm 11, FFmpeg y FFprobe en el PATH. Probado en Linux con FFmpeg 7.1, libx264, AAC y loudnorm. Usa un volumen local con soporte de SQLite y enlaces duros. Para las pruebas de navegador usa Chrome o Chromium con soporte H.264 y AAC. Si el ejecutable no está en `/usr/bin/chromium`, indica su ruta en `PLAYWRIGHT_CHROME_PATH`, por ejemplo `PLAYWRIGHT_CHROME_PATH="$(command -v google-chrome)" pnpm test:e2e`.

```sh
pnpm install --frozen-lockfile
pnpm check:media
pnpm demo
pnpm dev
```

Abre http://127.0.0.1:3000. El comando opcional de demostración crea cuatro proyectos con dos clips de cuatro segundos, ruido y tono de prueba. Espera a que termine antes de arrancar la web. En una carpeta vacía tarda alrededor de un minuto en una máquina de cuatro núcleos. Necesita espacio para las fuentes y los intermedios. Las imágenes se incluyen en el repositorio y no hay que descargar medios para generar la demo.

Para trabajar con tus vídeos, coloca la música directamente en `imports/` y los clips en una subcarpeta, por ejemplo `imports/vacaciones/A.mov` y `imports/pista.wav`. Puedes cambiar las rutas en una copia de `.env.example` llamada `.env`. No expongas el servidor de desarrollo a Internet. Usa carpetas distintas para originales y trabajo. El procesamiento manual se realiza sin claves de IA.

En **Nuevo proyecto** elige nombre, carpeta, pista y duración que quepa en los medios. Usa 6 s para la demo. La primera selección local reparte el metraje por orden de archivo. En **Clips** puedes reproducir los proxies. En **Montaje** usa las flechas para reordenar, selecciona un fotograma para verlo ampliado y prueba **Editar corte → Acortar** con 15 frames. **Vista previa** mostrará la siguiente versión de 5,5 s cuando termine la verificación. La pista original se puede alternar si está disponible. Las ventanas de la misma fuente no pueden solaparse.

En `workspace/<id>/output/final.mp4` se encuentra la última exportación válida. La base `workspace/jobs.sqlite` registra órdenes y revisiones. Si el worker se interrumpe, al reiniciarlo con `pnpm worker` puede tardar hasta 15 s en recuperar la reserva. Evita ejecutar dos workers simultáneamente. Al cancelar se conserva la salida anterior. Reimportar reinicia la selección. Para archivar, detén ambos procesos y copia juntos el workspace y las fuentes. Para reiniciar en limpio usa una nueva raíz de trabajo. No borres artefactos sueltos referenciados por la base.

## Pruebas

Detén el servidor de desarrollo antes de arrancar Playwright para evitar conflictos con Vite. Las pruebas usan medios sintéticos y directorios temporales independientes.

```sh
pnpm typecheck
pnpm test
pnpm test:integration
pnpm test:e2e
pnpm build
```

Consulta [el encargo](docs/spec.md) y [la procedencia de código y medios](docs/reuse.md). El formato de salida es 1920 × 1080 a 30 fps. Los clips HDR se excluyen con diagnóstico. La verificación de LUFS se realiza después de la codificación. Las señales de prueba no representan una valoración de calidad artística.

## Automatización

Los modos se eligen al crear un proyecto. La demostración de IA es local y usa respuestas sintéticas identificadas en pantalla. El modo automático exige marcar la autorización y configurar `GOOGLE_GENERATIVE_AI_API_KEY` en el worker. Usa los modelos configurados en .env para describir de tres a cinco imágenes por clip, extraer segmentos del WAV y seleccionar cortes. La pista musical se analiza en local. Usa solo material con permiso para enviarlo a Gemini. Con clips largos se puede superar el límite del proveedor, en cuyo caso habrá que reducir su duración o usar el modo manual. Los fallos de validación se indican en el resumen.

La estimación opcional de costes usa un objeto JSON `PRICES_PER_MILLION` con claves iguales a los identificadores de modelo y valores con campos numéricos `input` y `output` en USD por millón de tokens. Sin precio se muestra «coste desconocido». Los precios, el cupo y la disponibilidad de modelos dependen de tu cuenta.

El análisis de pulsos es una heurística para pistas de tempo estable. Si no hay confianza mantiene los límites. También puedes indicar BPM y el segundo del primer pulso. El control de nitidez usa el filtro blurdetect de FFmpeg y señala las muestras dudosas en naranja. No identifica personas ni verifica automáticamente que sus caras queden dentro del encuadre. La corrección automática solo se aplica a cortes sin bloquear cuando mejora el número de muestras dudosas sin cambiar la duración.

## Bloodshot experimental

La exportación predeterminada funciona sin Bloodshot. Para probar el segundo motor, instala [Bloodshot v0.1.1](https://github.com/anomalyco/bloodshot/releases/tag/v0.1.1) y comprueba `bloodshot --version`. En Linux x64 necesita las bibliotecas compartidas de FFmpeg 8. Usa un ejecutable o un lanzador local en `BLOODSHOT_PATH` que encuentre sus propias bibliotecas y los binarios ffmpeg y ffprobe. Deja `RENDER_ENGINE=ffmpeg` para empezar. Activa `BLOODSHOT_ENABLED=true`, reinicia web y worker, y elige Bloodshot desde Vista previa. El selector inicia otra exportación.

El adaptador compila el plan en un proyecto JSON con tiempos de corte absolutos. Valida el documento con `project validate` y usa `project still` y `project render --no-audio`. La CLI 0.1.1 puede elegir FFmpeg internamente. El backend se registra por separado del adaptador. Se conserva la imagen exportada y se incorpora la mezcla común con FFmpeg. Si falla el adaptador se vuelven a generar las muestras con el motor base y se informa el motivo. Un fallo de QA no provoca un segundo render automático con otro motor.

Para verificar el segundo motor antes de activarlo, configura la ruta al ejecutable y lanza la prueba de contrato. La prueba exige la versión exacta y falla si la exportación usa la recuperación con FFmpeg.

```sh
export BLOODSHOT_PATH=/ruta/al/ejecutable/bloodshot
pnpm test:engines
BLOODSHOT_ENABLED=true pnpm test:e2e
```

El selector comprueba el binario y conserva el resultado durante 15 segundos. El worker lo comprueba otra vez al iniciar el intento. En **Vista previa** el motor, la versión, el backend, las mediciones y el aviso de recuperación corresponden al MP4 disponible. Los guarda el worker en `manifest.json` bajo `output.receipt`. Los proyectos antiguos recibirán esos datos en su siguiente exportación.

Con la configuración predeterminada, `pnpm test:integration` ejecuta el contrato de FFmpeg y las pruebas de recuperación funcionan sin instalar Bloodshot. La prueba adicional con el binario compara cada fotograma de una secuencia de seis segundos, la orientación, nueve muestras por motor y el audio PCM completo. La verificación cubre la plataforma y los medios probados.

Si un proyecto antiguo con vídeos de rango completo falla en el control técnico, usa **Resumen → Actualizar catálogo** y vuelve a exportar. La nueva ingesta convierte el rango de color y conserva los identificadores de los cortes.

### Cambios sin perder la edición

En **Resumen** puedes revisar los fotogramas, volver a exportar o cambiar de pista. **Actualizar catálogo** verifica las fuentes y aprovecha la caché de las que no cambiaron. Si una fuente usada desapareció o cambió de contenido se protege el montaje activo. **Reimportar** vuelve a construir la selección previa confirmación. **Proponer otro montaje** genera una alternativa que puedes descartar o aceptar. Pedir otra propuesta en modo automático puede generar cargos. Las acciones del resumen respetan las dependencias del pipeline. Los tiempos corresponden al intento más reciente y los tokens al acumulado del proyecto.

Los tests del SDK interceptan las solicitudes con respuestas locales. No necesitan una cuenta de Google, ni prueban que un modelo específico esté habilitado. Para verificar tu integración real, usa primero clips de prueba que puedas compartir y comprueba el modelo, la transcripción y la selección sugerida antes de importar vídeos personales.

Consulta la [validación local](docs/verification.md) para ver la cobertura y las limitaciones de las pruebas.

### Probar la fase 2

1. Inicia el estudio con `pnpm dev`. En **Nuevo proyecto**, selecciona una carpeta de 10–30 clips, una pista y una duración compatible. **Demostración · IA simulada** permite probar todo en local. Los textos, las puntuaciones y los eventos de audio son ejemplos fijos. El sonido que se reproduce es el original. En **Automático · Gemini** el formulario exige clave y autorización.
2. Sigue el contador de clips en **Resumen**. Si la pista o los vídeos son demasiado cortos, usa **Ajustar a … y continuar**. Si falla el análisis, **Clips → Reintentar este clip** recupera solo el pendiente. **Reintentar pendientes** procesa los que faltan. La dirección espera a tener el catálogo completo.
3. En **Clips** pulsa una frase, voz o risa para escuchar el proxy desde ese instante. «Sin analizar» indica que falta una medición, «No detectada» que la lista está vacía. «Sin pista» identifica clips sin audio. En proyectos antiguos, **Actualizar catálogo** genera los proxies con audio y el nuevo muestreo. En modo Gemini esto puede generar cargos por el cambio de muestras y de versión.
4. En **Montaje** revisa los tres actos y los avisos. Acorta un corte. En **Vista previa → Detalles del procesamiento** compara solicitudes, tokens, coste y tiempos antes y después. La edición vuelve a verificar y exportar sin pedir otra propuesta ni repetir el análisis. Descarga el MP4 cuando la versión exportada coincida con la del proyecto.

Los límites `AI_CONCURRENCY` y `MEDIA_CONCURRENCY` aceptan 1–4 y usan 2 por defecto. `AI_TIMEOUT_MS` limita cada intento, con 120000 ms por defecto. El worker procesa una exportación a la vez. Las pruebas de navegador necesitan FFmpeg con libx265 para crear la muestra de HEVC.

`pnpm test:e2e` genera las fuentes de prueba y descarga la segunda revisión en `test-results/`. Para la comprobación **facturable y opcional** de Gemini configura la clave y los modelos en `.env` y ejecuta `HS_ALLOW_LIVE_GEMINI=true pnpm test:gemini`. Esta prueba envía solo datos derivados de clips sintéticos creados en una carpeta temporal y comprueba la edición sin llamadas nuevas. No accede a la biblioteca personal. La suite ordinaria funciona sin red y sin claves.
