# Heirloom Studio

Editor local para armar películas familiares en tres actos. El servidor TanStack Start y el worker de Effect son procesos distintos. Pueden trabajar con el navegador cerrado. Las rutas se resuelven en el equipo que ejecuta Node.

Con un primer montaje listo, abre **Hablar con el director**. Elige una toma y prueba «Conserva su voz, quita la música y termina con el abrazo». Compara el resultado antes de guardar. El modo local funciona sin clave. [Cómo dirigir el montaje y configurar Gemini u OpenAI](docs/director.md) · [Conectar un agente por MCP o CLI](docs/agentes-cli.md).

## Inicio

Usa Node 24, pnpm 11, FFmpeg y FFprobe en el PATH. Probado en Linux con FFmpeg 7.1, libx264, AAC y loudnorm. Usa un volumen local con soporte de SQLite y enlaces duros. Para las pruebas de navegador usa Chrome o Chromium con soporte H.264 y AAC. La prueba de importación HLG requiere zscale, tonemap y libx265 de 10 bits. Si el ejecutable no está en `/usr/bin/chromium`, indica su ruta en `PLAYWRIGHT_CHROME_PATH`, por ejemplo `PLAYWRIGHT_CHROME_PATH="$(command -v google-chrome)" pnpm test:e2e`.

```sh
pnpm install --frozen-lockfile
pnpm check:media
pnpm demo
pnpm dev
```

Abre http://127.0.0.1:3000. El comando opcional de demostración crea cuatro proyectos con dos clips de cuatro segundos, ruido y tono de prueba. Espera a que termine antes de arrancar la web. En una carpeta vacía tarda alrededor de un minuto en una máquina de cuatro núcleos. Necesita espacio para las fuentes y los intermedios. Las imágenes se incluyen en el repositorio y no hay que descargar medios para generar la demo.

Para trabajar con tus vídeos, coloca la música directamente en `imports/` y los clips en una subcarpeta, por ejemplo `imports/vacaciones/A.mov` y `imports/pista.wav`. Puedes cambiar las rutas en una copia de `.env.example` llamada `.env`. No expongas el servidor de desarrollo a Internet. Usa carpetas distintas para originales y trabajo. El procesamiento manual se realiza sin claves de IA.

En **Nuevo proyecto** elige nombre, carpeta, pista y duración que quepa en los medios. Usa 6 s para la demo. El estilo Crónica reparte el metraje en orden de archivo. En **Clips** puedes reproducir los proxies. En **Montaje** usa las flechas para reordenar, selecciona un fotograma para verlo ampliado y prueba **Editar corte → Acortar** con 15 frames. **Vista previa** mostrará la siguiente versión de 5,5 s cuando termine la verificación. La pista original se puede alternar si está disponible. Las ventanas de la misma fuente no pueden solaparse.

Para contar una historia con tu propia grabación, abre **Nuevo proyecto → Crear con una nota de voz y fotos**. Elige un WAV, M4A o MP3 de hasta un minuto y de tres a cinco fotos. Deja al menos dos segundos por foto. Ordena las imágenes y escucha la nota. Puedes marcar cuándo entra cada foto, deshacer la última marca y volver a escuchar antes de dar permiso. Tras crear la película, mover un corte en Montaje también mueve ese fragmento de voz.

En una copia privada, **Incluir los archivos importados** conserva la grabación original. Los créditos familiares se incluyen por separado. Consulta el [ensayo con cinco fotografías](docs/validation/helsinki.md) y la [guía de sincronización](docs/validation/voice-timing.md).

En `workspace/<id>/output/final.mp4` se encuentra la última exportación válida. La base `workspace/jobs.sqlite` registra órdenes y revisiones. Si el worker se interrumpe, al reiniciarlo con `pnpm worker` puede tardar hasta 15 s en recuperar la reserva. Evita ejecutar dos workers simultáneamente. Al cancelar se conserva la salida anterior. Reimportar reinicia la selección. Para conservar toda la biblioteca, detén ambos procesos y copia juntos el workspace y las fuentes. Para una película, elige **Vista previa → Guardar una copia privada**. Puedes abrir la copia en **Mis proyectos → Recuperar una copia**. [Qué se guarda y cómo recuperar sin conexión](docs/portability.md). Para reiniciar en limpio usa una nueva raíz de trabajo. No borres artefactos sueltos referenciados por la base.

## Pruebas

Detén el servidor de desarrollo antes de arrancar Playwright para evitar conflictos con Vite. Las pruebas usan medios sintéticos y directorios temporales independientes.

```sh
pnpm typecheck
pnpm test
pnpm test:integration
pnpm test:e2e
pnpm build
```

Consulta [el encargo](docs/spec.md) y [la procedencia de código y medios](docs/reuse.md). El formato predeterminado es 1920 × 1080 a 30 fps. Al crear un proyecto también se puede elegir vertical 1080 × 1920 o UHD 3840 × 2160. HLG y PQ con primarias BT.2020 y matriz BT.2020 no constante se convierten a SDR BT.709 con zscale y tonemap. Las combinaciones desconocidas se excluyen con diagnóstico. La verificación de LUFS se realiza después de la codificación. Las señales de prueba no representan una valoración de calidad artística.

## Automatización

Los modos se eligen al crear un proyecto. La demostración de IA es local y usa respuestas sintéticas identificadas en pantalla. El modo automático exige marcar la autorización y configurar la clave en [Conexiones](docs/google-fotos.md) o en el entorno del servidor y el worker. Usa los modelos de Gemini para describir de tres a cinco imágenes por clip, extraer segmentos del WAV y seleccionar cortes. La pista musical se analiza en local. Usa solo material con permiso para enviarlo a Gemini. Con clips largos se puede superar el límite del proveedor, en cuyo caso habrá que reducir su duración o usar el modo manual. Los fallos de validación se indican en el resumen.

La estimación opcional de costes usa un objeto JSON `PRICES_PER_MILLION` con claves iguales a los identificadores de modelo y valores con campos numéricos `input` y `output` en USD por millón de tokens. Sin precio se muestra «coste desconocido». Los precios, el cupo y la disponibilidad de modelos dependen de tu cuenta.

El análisis de pulsos es una heurística para pistas de tempo estable. Si no hay confianza mantiene los límites. También puedes indicar BPM y el segundo del primer pulso. El control de nitidez usa el filtro blurdetect de FFmpeg y señala las muestras dudosas en naranja. No identifica personas ni verifica automáticamente que sus caras queden dentro del encuadre. La corrección automática solo se aplica a cortes sin bloquear cuando mejora el número de muestras dudosas sin cambiar la duración.

## Bloodshot experimental

La exportación predeterminada funciona sin Bloodshot. Para probar el segundo motor, instala [Bloodshot v0.1.1](https://github.com/anomalyco/bloodshot/releases/tag/v0.1.1) y comprueba `bloodshot --version`. En Linux x64 necesita las bibliotecas compartidas de FFmpeg 8. Si usas un lanzador local en `BLOODSHOT_PATH`, coloca los binarios de FFmpeg 8 o posterior y ffprobe en el `PATH` de ese lanzador. Deja `RENDER_ENGINE=ffmpeg` para empezar. Activa `BLOODSHOT_ENABLED=true`, reinicia web y worker, y elige Bloodshot desde Vista previa. El selector inicia otra exportación.

El adaptador compila el plan en un proyecto JSON con tiempos de corte absolutos. Valida el documento con `project validate` y usa `project still` y `project render --no-audio`. La CLI 0.1.1 puede elegir FFmpeg internamente. El backend se registra por separado del adaptador. Se conserva la imagen exportada y se incorpora la mezcla común con FFmpeg. Si falla el adaptador se vuelven a generar las muestras con el motor base y se informa el motivo. Un fallo de QA no provoca un segundo render automático con otro motor.

Para verificar el segundo motor antes de activarlo, configura la ruta al ejecutable y lanza la prueba de contrato. La prueba exige la versión exacta y falla si la exportación usa la recuperación con FFmpeg.

```sh
export BLOODSHOT_PATH=/ruta/al/ejecutable/bloodshot
pnpm test:engines
BLOODSHOT_ENABLED=true pnpm test:e2e
```

El selector comprueba el binario y conserva el resultado durante 15 segundos. El worker lo comprueba otra vez al iniciar el intento. En **Vista previa** el motor, la versión, el backend, las mediciones y el aviso de recuperación corresponden al MP4 disponible. Los guarda el worker en `manifest.json` bajo `output.receipt`. Los proyectos antiguos recibirán esos datos en su siguiente exportación.

`bloodshot --version` comprueba la CLI. Si una muestra o un render de Bloodshot detecta que el FFmpeg que lanzó no admite el filtro necesario, **Vista previa** indica que configures FFmpeg 8 o posterior en el `PATH` de su lanzador. La exportación continúa con el motor base, que conserva sus requisitos habituales. [Verificación de ambos lanzadores](docs/validation/bloodshot-runtime.md)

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

`pnpm test:e2e` genera las fuentes de prueba y descarga la segunda revisión en `test-results/`. Para la comprobación **facturable y opcional** de Gemini configura la clave en el Llavero o en el entorno y ejecuta `HS_ALLOW_LIVE_GEMINI=true pnpm test:gemini`. Esta prueba envía solo datos derivados de clips sintéticos creados en una carpeta temporal y comprueba la edición sin llamadas nuevas. No accede a la biblioteca personal. La suite ordinaria funciona sin red y sin claves.

## Fases 4 a 6 · Editar material del teléfono

En **Nuevo proyecto**, arrastra vídeos o elige archivos. Se copian por streaming en una carpeta nueva de la biblioteca. Una pista WAV o MP3 incluida se guarda en la raíz y queda seleccionada. La selección local admite hasta 150 vídeos solos o 1150 archivos si incluye fotos, cada uno de menos de 8 GB. Puedes cancelar la copia antes de que termine. Para evitar duplicar originales grandes, sigue disponible la selección de carpetas de `imports/`. Las fotos JPG, PNG y WebP duran cuatro segundos en el catálogo. En un montaje puedes mantener hasta seis segundos las fotos que tienen un máster de edición compatible. HEIC no se admite en esta versión.

Elige estilo, formato y duración al crear el proyecto. **Íntimo** busca planos más largos y **Dinámico** favorece los cambios de imagen. Ambos reparten las tomas en tres actos y evitan firmas visuales repetidas mientras haya alternativas suficientes. El ajuste al pulso protege intervalos de voz y risas. Al mezclar orientaciones, los perfiles creativos y la salida vertical conservan el primer plano completo y extienden el fondo con desenfoque. No hay seguimiento facial. Se normaliza desde la fuente al tamaño del proyecto. Un archivo pequeño se amplía en 4K sin recuperar detalle ausente.

La línea de tiempo de **Montaje** lleva a cada corte. En **Editar corte**, pide «otra toma», «más movimiento», «más calma», «mantén el audio» o «sin audio». La interpretación es local y se limita a estas intenciones y a eventos catalogados. «Busca una risa», «una sonrisa», «un abrazo» o «una conversación» requieren evidencia. La selección se presenta como propuesta de la misma duración. Puedes descartarla. En automático, Gemini solo recibe muestras con consentimiento. Los eventos visuales se limitan a las imágenes muestreadas. La demostración usa datos simulados.

**Vista previa** conserva enlaces a las cinco últimas exportaciones distintas del proyecto para comparar y descargar. Los detalles distinguen generación y reutilización. Cuando el motor informa fotogramas, el progreso de codificación y comprobación se muestra con los valores reales de cada etapa. Un MP4 verificado se comprueba por huella y se vuelve a decodificar incluso en una repetición.

### Lanzador para macOS

Tras instalar Node 24, pnpm, las dependencias y las herramientas de línea de comandos de Xcode, cierra el servidor anterior y ejecuta estos comandos desde el repositorio una vez.

```sh
pnpm install --frozen-lockfile
pnpm mac:install
open "$HOME/Applications/Heirloom Studio.app"
```

El lanzador compilado y firmado localmente inicia el servidor y el worker del repositorio instalado. Abre Brave o el navegador predeterminado. En la barra de menús usa **Heirloom → Salir y detener el estudio**. Vuelve a instalarlo si mueves la carpeta o cambias el binario de Node. Mantén el repositorio y sus dependencias instalados. La aplicación utiliza las variables de `.env`. No se empaquetan bibliotecas multimedia ni credenciales.

### Aceptación local de Zapallar 2026

Se requiere Bloodshot 0.1.1 y FFmpeg con zscale, tonemap, blurdetect y libx264. Si tu instalación de Homebrew no incluye estos filtros, instala `ffmpeg-full` y coloca su directorio bin antes en el PATH. Configura `BLOODSHOT_PATH` si la CLI no está en PATH. Para evaluar la aceleración de la ingesta en Mac, pon `HEIRLOOM_VIDEOTOOLBOX=true` en `.env`. Si el codificador hardware no está disponible, se reintenta con libx264. El contador de hardware indica cuántos clips usaron esa vía.

- **Originales**. Con los 12 vídeos en `imports/Zapallar 2026/` y el WAV de prueba en la raíz, ejecuta `pnpm qa:zapallar`. Si el nombre de la pista es distinto, define `ZAPALLAR_TRACK` con su nombre de archivo. No uses la carpeta convertida a SDR.
- **Réplica sin material personal**. Ejecuta `pnpm qa:zapallar --synthetic`. Esta variante necesita libx265 de 10 bits y genera patrones de vídeo de 320 × 180 y tonos.
- Cada ejecución tiene su propia carpeta `workspace/qa-zapallar-*/`. No se cambian las cachés ni los proyectos existentes. Se compara una edición manual a 100 BPM en ambos motores y se comprueba la repetición de cada uno, sin usar Gemini. `resultados.json` registra métricas, formato, huellas y tiempos. La base y los vídeos permanecen en esa carpeta local. La primera medición incluye la preparación. Para comparar motores observa las etapas comunes y separa las repeticiones.
- Criterios técnicos de la muestra de referencia aparte de la meta de rendimiento de 120 s incluyen 12 fuentes, 11 HDR, 7 verticales, 900 fotogramas, controles de audio y vídeo, cero consumo de IA, sin recuperación de motor e integridad de originales. Quedan a revisión humana la fidelidad del color, las voces y el ritmo. Para el criterio creativo cuenta los cambios manuales hasta aprobar el primer montaje. La meta es tres o menos.

## Director local y prueba de montaje

En **Montaje**, escribe una intención y pulsa la flecha. Por ejemplo, «Empieza en la playa, luego un abrazo y termina al atardecer». El director propone hasta tres versiones a partir del catálogo local. Busca temas en nombres y descripciones y gestos en los eventos analizados. Reconoce órdenes de ritmo, posición, ambiente y música. Comprueba las coincidencias antes de aprobar. Los nombres pueden ser imprecisos. El director no reconoce personas por identidad.

Reproduce el borrador con la pista, arrastra una toma o usa las flechas para cambiar su posición. Deshacer y rehacer funcionan durante la sesión del borrador. **Guardar y exportar** crea una nueva versión. **Volver al original** permite retomar la edición por corte. El color cálido, el blanco y negro, los fundidos a negro entre actos, la portada y el crédito son opcionales. Los textos requieren el filtro drawtext y una fuente Serif en FFmpeg. La previsualización rápida usa proxies y una mezcla aproximada. El control de encuadres inspecciona las fuentes antes de aplicar los acabados.

Consulta la [prueba de aceptación familiar](docs/aceptacion-familiar.md) para comparar películas y ejecutar el ensayo mixto de Zapallar.

## macOS · Instalador y Fotos

El paquete de prueba para Apple Silicon se crea en el trabajo `mac-launcher` del [CI](https://github.com/computindev/heirloom-studio/actions/workflows/ci.yml). Inicia sesión en GitHub, abre una ejecución correcta de main y descarga **Heirloom-Studio-macOS** durante los siete días de conservación. Descomprime el ZIP, abre el DMG y arrastra la aplicación a Aplicaciones. Usa macOS 13 o superior, Node 24 y FFmpeg con los filtros indicados para Zapallar. El paquete incluye el estudio y sus dependencias de JavaScript. No incluye Node, FFmpeg ni Bloodshot. El DMG tiene firma local de la aplicación, sin certificado Developer ID ni notarización de Apple. Si Gatekeeper lo bloquea, compila localmente con `pnpm mac:install` desde tu copia de confianza.

La primera apertura descomprime el estudio por versión en `~/Library/Application Support/Heirloom Studio/versions`. Si ya tienes el proyecto en `~/Developer/heirloom-studio`, conserva sus rutas de biblioteca, configuración y proyectos. En otro caso utiliza la carpeta `Biblioteca` dentro de Application Support. Los proyectos y los medios permanecen separados de las versiones instaladas. Abre una sola instancia y cierra el servidor anterior antes de iniciar.

- En la barra de menús de Heirloom elige **Importar desde Fotos…**. Selecciona elementos en orden y escribe un nombre. El selector de macOS entrega solo los elementos elegidos y puede descargar originales de iCloud. Se copian en una carpeta nueva. Las imágenes HEIC se convierten a JPEG orientado, de hasta 4096 píxeles en el lado largo. Los MOV y MP4 se copian sin recodificar.
- Abre el estudio, elige el álbum en **Nuevo proyecto** y activa **Incluir fotos** si corresponde. Añade una pista local y selecciona el modo manual para trabajar sin proveedores de IA. **Mostrar biblioteca** abre la carpeta de importaciones.
- **Buscar actualizaciones al abrir** es opcional. Consulta la última compilación correcta de main en GitHub y ofrece un enlace al instalador. No transmite material familiar. El usuario conserva el control de la instalación. No se reemplaza el código automáticamente.
- Para crear un DMG ejecuta `pnpm mac:dmg` en el Mac desde un checkout limpio. El paquete usa el código de HEAD y una instalación limpia con el lockfile. No incorpora las carpetas imports, workspace ni la configuración de desarrollo.

## En el salón

En **Vista previa → Ver en TV** puedes usar AirPlay desde la app de Mac o pantalla completa con HDMI. Para elegir qué películas puede ver cada pantalla, pulsa **Activar Heirloom TV** si está apagado y abre **Gestionar pantallas**. Funciona en este equipo mientras Studio esté abierto. [Cómo vincular una pantalla y retirar permisos](docs/architecture/television.md) · [Plan para las apps de TV](docs/roadmap-tv.md).

Para regalar una versión completa, ve a **Abrir capítulos → Crear una copia para ver en familia**. Elige si quieres incluir algún subtítulo y comparte la carpeta con `Ver.html`. Esta [copia sin conexión](docs/portability.md#compartir-una-historia-para-ver-en-familia) es permanente y se guarda sin cifrar.

Para pedir una opinión sobre un momento, descarga el MP4 de la versión actual y el **visor familiar** en **Vista previa**. Si te devuelven un archivo de respuesta, ábrelo en **Montaje → Respuesta familiar**. Elige una marca para verla en pausa. [Cómo probar una imagen distinta sin perder la voz](docs/validation/returned-marks.md).

## Google Fotos y Gemini

Si Gemini falla al elegir los cortes y ya existe un catálogo completo, abre **Clips → Montar en local** para terminar la primera edición sin nuevas llamadas. **Reintentar con Gemini** puede consumir cuota. [Cómo recuperar la película y comprobar los modelos efectivos](docs/google-fotos.md#recuperar-un-montaje-de-gemini).

En **Mis proyectos → Conexiones** puedes guardar en el Llavero del Mac el JSON del cliente OAuth y la clave de Google AI Studio. [Sigue la guía de configuración y prueba](docs/google-fotos.md). **Probar Gemini** comprueba imagen, audio y montaje con datos ficticios y puede consumir cuota. En **Nuevo proyecto** puedes importar desde Google Fotos y editar en local. El análisis externo requiere una autorización independiente. Para probar el HDR original usa los archivos de cámara.

## Crear una película con tus fotos y vídeos

Puedes crear un solo proyecto local con 1000 fotos y 150 vídeos y añadir una pista musical aparte. Los archivos arrastrados conservan el orden de selección y las carpetas de la biblioteca se leen por nombre. Cada copia queda en la carpeta, incluso si repite el nombre o los bytes. El catálogo representa una sola vez cada fuente idéntica. El selector de Google Fotos admite 230 elementos con fotos o 30 vídeos solos. [Pruebas y límites del álbum local](docs/validation/large-local.md). Para probar tres minutos escribe **180** en **Duración en segundos**. Si eliges una pista propia, comprueba que alcance esa duración.

En **Manual · sin conexión** marca **Quiero elegir la historia antes de exportar** y pulsa **Descubrir historias**. Podrás probar distintos montajes antes de gastar tiempo en la exportación. Para escuchar una conversación desde el principio activa **Cuidar las voces**. Si Studio encuentra un fragmento completo y suficiente material, **Una voz para empezar** lo sitúa en la segunda toma sin música. La detección puede equivocarse. Escucha también los sonidos de fondo. Con Whisper instalado, **Interpretar conversaciones** permite elegir español o inglés y conserva una transcripción local.

Después de exportar, prueba a escribir «Hazla más íntima, incluye más fotos y conserva la voz original en la segunda escena». [Comparar el cambio y elegir otra foto](docs/director.md#una-foto-mientras-sigue-hablando). [Qué se comprobó con material de archivo](docs/validation/first-film.md).

### Ajustes de la película

1. En **Nuevo proyecto**, selecciona tus fotos JPEG, PNG o WebP y tus vídeos. Si solo arrastras fotografías, Studio ajusta la duración inicial cuando aún no la has editado. En una carpeta ya existente marca **Incluir fotos**.
2. En **Pista musical**, elige tu WAV o MP3 o una emoción de Walzer. Puedes escuchar doce segundos antes de crear el proyecto. **Ternura** deja espacio entre las notas, **Alegría** destaca el movimiento y **Nostalgia** usa un registro más grave. Los temas son composiciones originales de síntesis local, sin llamadas externas. El número de compases y el pulso se adaptan a la duración y la pieza resuelve al final. El ajuste manual de BPM se reserva para las pistas propias.
3. Elige la transición entre los tres actos. **Corte directo** conserva el impulso de la acción. **Encadenado suave** mezcla imágenes durante un máximo de 0,4 s sin cambiar la duración ni revelar material descartado. **Fundido a negro** marca una pausa. Para introducir la película puedes activar el título en el primer montaje.
4. En **Montaje → Color, fundidos y títulos** ajusta el acabado y el crédito. La previsualización utiliza copias ligeras y el resultado de la transición se comprueba en el MP4 exportado. En **Resumen** puedes cambiar de música y conservar la exportación anterior para comparar.
5. En **Vista previa → Ver en TV**, usa el reproductor de la app de Mac con AirPlay o reproduce a pantalla completa en tu monitor o televisor. La selección de la TV requiere un dispositivo compatible.

El motor [Walzer](https://github.com/DominikScholz/walzer) está fijado a `walzerjs@0.2.0` para componer la partitura. Un instrumento local sintetiza la resonancia de las cuerdas y la sala en estéreo a 48 kHz. Las pistas que ya guardaste con tu película se mantienen hasta que decidas cambiarlas. Las muestras de `public/music` se regeneran con `pnpm exec tsx scripts/music-previews.ts`. No se descargan instrumentos ni se evalúan programas enviados por usuarios. Al actualizar el paquete, comprobar las pruebas de audio, la duración del PCM, los encadenados en ambos motores y la generación de una película sin pista importada.

## Edición en familia

Al arrastrar un álbum local, Studio calcula una duración inicial de hasta un minuto a partir de las fotos y de los metadatos que el navegador puede leer. Se conserva la duración si ya la editaste. El resultado puede cambiar si hay duplicados, archivos dañados o formatos incompatibles. La importación completa comprueba el metraje disponible. En una crónica breve el editor reparte la selección a lo largo del álbum.

1. Elige **Íntimo** para planos largos y encadenados, **Festivo** para cortes en movimiento o **Evocador** para pausas entre actos. Estos ajustes cambian la música de Walzer. Se respeta una pista propia seleccionada. Puedes modificar los ajustes por separado. Los estilos de selección se aplican al montaje manual local.
2. Abre **Montaje**. Cuando el director encuentra un cambio posible, muestra la toma y el motivo. Puede completar un gesto o una conversación catalogados, proponer un plano diferente, acercar un corte a la música, prolongar el cierre o invitarte a escuchar una grabación. **Probar en borrador** añade el cambio a la misma pila de deshacer que una edición manual. Puedes omitirlo. No se envían datos a un proveedor ni se publica la propuesta.
3. En **Ajuste fino y sonido de la toma**, desplaza el fragmento o reparte el tiempo con la toma siguiente, de uno o cinco fotogramas en cada paso. Se mantienen el metraje total y los otros cortes. Verás minutos, segundos y fotogramas a 30 fps. El botón de bucle del visor repite la toma. Los controles de paso usan copias ligeras y los cambios de tiempo se aplican al original normalizado al exportar.
4. En los vídeos recién procesados con sonido, el gráfico muestra el nivel medio en intervalos de una décima de segundo. La franja resaltada corresponde al fragmento elegido. El nivel no identifica personas ni palabras. Activa el sonido toma por toma y elige cuánto debe bajar la música y el nivel de las grabaciones para toda la película. **Ambiente y música** aplica entradas y salidas más largas. Para diálogos, prueba **Priorizar las voces**. Las bajadas de música y fundidos en el visor son aproximados. Studio verifica la mezcla AAC antes de incorporarla al MP4.
5. **Guardar y exportar** crea una revisión. Si recargas sin exportar, puedes recuperar los cortes, títulos y ajustes de la misma revisión en esa pestaña. Son datos de sesión del navegador. Guarda antes de cerrar la pestaña. Deshacer hasta el original o descartar la recuperación elimina esa copia.

### Cuidar las voces

En **Nuevo proyecto** puedes desmarcar **Cuidar las voces**. En modo manual, con la opción activa, el trabajador analiza la pista normalizada en el equipo con [Silero VAD v6](https://github.com/snakers4/silero-vad) y ONNX Runtime para CPU. El modelo viene en las dependencias. Se guardan intervalos de voz en el proyecto, sin identificar a las personas ni transcribir lo que dicen. En modo automático se aprovecha el análisis ya autorizado. El modo de simulación queda fuera de esta opción.

El primer montaje reúne intervenciones de una grabación separadas por hasta 1,6 s. Intenta dejar 8 fotogramas antes y 16 después. Puede tomar tiempo de planos sin sonido conservado ni eventos detectados. En un saludo breve baja la pista según la mezcla elegida. A partir de 0,9 s de diálogo retira la música de la toma completa, incluidas sus pausas. La música tarda aproximadamente un tercio de segundo en salir y 0,6 s en volver. También deja espacio a las risas, a los gestos registrados y al cierre tranquilo si hay margen.

- En **Montaje**, pulsa la pista debajo de cada toma para alternar la música. **Solo original** conserva la grabación. **Silencio** apaga ambas pistas. En **Ajuste fino** las líneas verdes indican dónde se detectó voz. Comprueba las decisiones escuchando la grabación antes de compartir. El ruido, las canciones y las conversaciones muy separadas pueden producir errores.
- Cuando el intercambio queda cortado, la primera versión conserva la imagen con el micrófono apagado. **Probar en borrador** puede recuperar la conversación redistribuyendo los planos o, si hace falta y hay metraje y música disponibles, proponiendo una duración mayor. La ampliación requiere aceptación. La vista previa usa la música disponible y Walzer adapta su duración al exportar. Una pista propia fija el máximo.
- Prueba «quita la música», «solo la voz» o «devuelve la música» en **Editar corte**. Revisa la propuesta antes de aceptarla. Al cambiar de fuente se restablece la música de esa toma.

### Interpretar conversaciones

[Configurar Whisper local o usar Gemini y entender las sugerencias de música](docs/conversaciones.md). En los proyectos nuevos puedes pedir que la selección tenga en cuenta el contenido de las frases. El editor muestra la intervención, el criterio de montaje y la mezcla. Walzer puede adaptar la pista inicial si lo autorizas.

### Trabajar desde dos ventanas

Una propuesta pertenece a una versión y tiene un identificador propio. Si alguien la sustituye mientras la revisas, Studio pide que abras la vigente antes de aceptarla. Lo mismo se aplica al cancelar o reintentar un trabajo. La propuesta detalla la voz y la música de cada toma. Si quedó un borrador en esa pestaña, revísalo en **Montaje**. Puedes recuperarlo sobre otra versión compatible o descargar las decisiones si el catálogo cambió.

Las exportaciones vuelven a usar la copia identificada de la pista. Si cambias un WAV en la carpeta de importación, la versión guardada conserva su sonido. Para usar otra grabación, impórtala como pista nueva y selecciónala en **Resumen**. Los originales siguen siendo necesarios para reimportar o actualizar el catálogo.

El consumo de análisis aparece en **Resumen**, incluso cuando falla el primer montaje. Una respuesta ya enviada a Gemini puede llegar después de cancelar. Su consumo se suma al proyecto y el trabajador deja de iniciar las solicitudes pendientes. Si falta el desglose necesario para aplicar las tarifas, Studio avisa que el coste se desconoce.

### Encontrar un recuerdo y probar otra versión

En **Clips → Recuerdos entre años** confirma las fechas de cámara o anota el año y la fuente. Repite el nombre de una ocasión en dos años distintos. Revisa las fotos, escucha la propuesta y elige si quieres exportarla. Puedes hacerlo incluso antes de elegir tu primera historia. Para que aparezca una sugerencia al abrir la app, activa **Sugerir en Inicio con fechas y miniaturas**. Las [notas privadas](docs/product/rediscovery.md) se quedan en la biblioteca, salvo que decidas incluirlas en una copia.

En **Clips** busca palabras de una descripción o transcripción, con o sin tildes. Filtra por fotos, vídeos, voz, risas, gestos, uso en el montaje o análisis pendiente. Al abrir una coincidencia con tiempo conocido se reproduce ese tramo. Puedes repetirlo o seguir con la grabación. La búsqueda usa solo el catálogo local.

En **Vista previa**, si la exportación actual tiene diálogo transcrito, activa **Subtítulos**, busca una frase o pulsa la línea para ir a ese momento. Solo se incluyen frases completas cuyo sonido se conserva. Se omiten las intervenciones marcadas como delicadas. Revisa el texto y posibles errores de detección antes de compartirlo. Los archivos WebVTT y SRT se descargan por separado del MP4.

En **Vista previa → Subtítulos locales** puedes añadir o corregir una pista de la película exportada. Marca el inicio y el final de cada frase, revisa la pista y guárdala. También funciona con una copia recuperada sin transcripción. La pista pertenece solo a esa exportación y se guarda en la biblioteca de este equipo. Descárgala aparte si quieres conservarla al cambiar de equipo. [Detalles de la edición local](docs/validation/owner-captions.md).

Para leer esa pista en una sola TV, abre **Gestionar pantallas**, elige la pantalla y la película, pulsa **Revisar la pista local** y marca **Incluir esta pista local en la TV**. Puedes elegir una pista o compartir sin texto. Si más adelante corriges la pista, retira la película de esa pantalla y vuelve a compartirla. [Prueba con dos pantallas](docs/validation/caption-grant.md).

Abre **Historial de edición** para proponer uno de los últimos 20 montajes anteriores que tengan una exportación compatible. Se recuperan los cortes y el acabado con la música actual. En **Comparar cortes y sonido** puedes alternar entre la versión guardada y la propuesta desde el primer cambio. La prueba local usa copias ligeras. Solo **Aceptar y exportar** crea otra versión. Consultar, proponer o descartar no invoca al director de Gemini.
