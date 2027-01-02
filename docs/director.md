# Dirigir una película en Heirloom Studio

Abre un proyecto que ya tenga un montaje. Guarda o descarta los cambios pendientes en **Montaje**. Pulsa **Hablar con el director** y elige una toma. Puedes escribir en español o inglés. Las respuestas de edición se muestran en español.

## Cómo señalar una toma

«Deja respirar la toma 3 y quita la música» aplica los dos cambios a la tercera toma. Si la mueves, puedes continuar con «y deja solo su voz». Un punto o un punto y coma vuelve a la selección inicial para la siguiente petición sin número. Si vuelves a señalar una posición que cambió de grabación al mover una toma, el Director te pide separar los pasos. Revisa antes el nuevo orden y elige la grabación que quieras cambiar.

Con «Deja respirar esta escena», el Director busca espacio antes de la respuesta siguiente. Si el sonido sigue alto entre dos voces próximas, prueba una pausa breve y avisa para que escuches el corte. El volumen por sí solo no permite distinguir una voz del ambiente. Puedes indicar una duración, por ejemplo «Alarga la toma 3 en 12 fotogramas». Se respetan los intervalos de voz y los gestos ya detectados.

## Una primera prueba sin clave

1. Selecciona **Local** y pide «Revisa el montaje». Si hay una recomendación, el director explica qué cambiaría. «Aplica la sugerencia 1» la ensaya sin exportar. También puedes pulsar **Probar esta idea** cuando aparezca una sugerencia al abrir el chat.
2. Selecciona una toma con sonido y prueba «Conserva su voz, quita la música y termina con el abrazo». Se conserva la grabación de la toma seleccionada, incluidos los demás sonidos. El director no identifica ni aísla personas. Si no encuentra un abrazo completo, avisa qué parte falta.
3. Abre **Comparar cortes y sonido**. Alterna entre **Versión guardada** y **Propuesta**. El reproductor parte del primer cambio y permite avanzar hasta el siguiente. El acabado de la prueba es aproximado. Las transiciones y la mezcla definitiva se procesan al exportar.
4. Añade otra petición, por ejemplo «Deja respirar la última toma». Se sumará tiempo si lo permiten el archivo, la música y los demás cortes. Usa **Deshacer cambio** para regresar a la prueba anterior. Puedes deshacer hasta 15 cambios. Las preguntas y las aclaraciones no consumen esos pasos. **Empezar de nuevo** borra la conversación y sus pruebas.
5. **Pasar a revisión** deja una propuesta en el proyecto. Puedes cerrar el navegador y recuperarla. Solo **Aceptar y exportar** crea la versión siguiente. **Descartar** conserva la edición anterior.

La conversación y las pruebas del chat se mantienen en la pestaña mientras sigas en la misma página. Se pierden al recargar o cambiar de vista. Pasa a revisión antes de salir si quieres conservar la propuesta. Los tiempos se calculan a 30 fotogramas por segundo. El director comprueba el catálogo y la versión antes de aceptar una petición. Si cambió la edición, abre la versión al día y empieza otra conversación.

## Comparar el viento en una grabación

Si elegiste **Escuchar el ambiente** para una grabación breve y continua, abre el director local y pide «Reduce el viento». En **Comparar cortes y sonido**, reproduce la **Propuesta** y cambia a **Versión guardada** para escuchar el mismo instante. El filtro atenúa los graves del micrófono. Escucha si también cambia un sonido que te importa. Puedes pedir «Deja el sonido original sin filtro» para recuperarlo.

Envía el ajuste solo, en un mensaje. **Pasar a revisión** te permite descartar la prueba o aceptar y exportar una versión con ese sonido. La comparación utiliza la imagen ligera y el audio de entrega de la grabación comprobada. Si falta el micrófono, recupera los archivos y pulsa **Reintentar fragmento**. [Prueba del director con ambos sonidos](validation/direct-wind.md)

## Proteger una toma

En **Montaje**, elige una toma. Abre **Ajuste fino y sonido de la toma** para ajustar sus límites y escucharla en bucle. Para oír solo la grabación, activa **Sonido original** y desactiva la música hasta que veas **Solo original**. También puedes elegir **Foto sobre la voz**.

Pulsa **Proteger esta toma**. La protección conserva la selección completa, el sonido, la pausa musical y la foto elegida. Funciona también con imágenes fijas y vídeos sin sonido. El botón junto al director local te lleva al momento en la película. **Original** muestra los tiempos de la fuente en minutos, segundos y fotogramas a 30 fps. El último fotograma indicado queda fuera de la selección.

Prueba **Cerca** y **En movimiento**. Con una toma protegida, estas opciones cambian el orden y mantienen juntas las grabaciones continuas. Si el material consiste en un solo pasaje, puede que no haya un segundo orden. **Proponer otro montaje** también reorganiza las tomas en tu equipo, incluso en un proyecto automático. En **Comparar cortes y sonido**, pulsa **Ir a la toma protegida** en cada versión.

Si un cambio afecta a la toma, usa **Deshacer**, elige **Proteger esta en su lugar** o pulsa **Quitar protección**. Puedes deshacer o rehacer la protección. El borrador se queda en esta pestaña hasta que pulses **Guardar y exportar**. Después, los [agentes locales](agentes-cli.md#tomas-protegidas) también verán tu decisión.

Si una versión anterior cambia la toma, aún puedes verla en **Vista previa** mientras esté en la lista de exportaciones. Para volver a proponerla o reimportar, quita la protección y guarda. Al recuperar un borrador de una versión anterior, prevalece la protección guardada en la versión actual.

### Proteger la respuesta y cambiar la imagen

En **Montaje**, elige la toma donde se oye la voz. Si hay una conversación detectada y completa, pulsa **Oír original** y reproduce el fragmento. Comprueba que la pregunta, la pausa y el final están ahí. **Incluir el contexto audible antes y después** puede añadir hasta un segundo antes y nueve décimas después, siempre que estén en el montaje. El indicador usa minutos, segundos y fotogramas a 30 fps.

Pulsa **Proteger respuesta completa** para conservar esa grabación aunque cambies la foto. Puedes probar otra imagen en **Ajuste fino y sonido de la toma → Foto sobre la voz**, acortar los extremos libres o cambiar el orden. Las tomas que forman la respuesta quedan señaladas. La protección conserva el micrófono, su nivel por toma y las pausas de música durante ese intervalo. Mover la escena puede cambiar qué parte de la canción suena. Comprueba el resultado final en **Vista previa**.

Hay una sola protección activa. Elegir otra reemplaza la anterior. Si la voz se corta o cambia su mezcla, usa **Deshacer**. Si la detección se saltó una palabra, vuelve a escuchar con contexto. Cuando falte una parte o no aparezca la opción, puedes ajustar los cortes y proteger la toma entera. Guarda y exporta solo cuando estés conforme.

## Una foto mientras sigue hablando

En una película con grabaciones y fotos sin usar, escribe «Hazla más íntima, incluye más fotos y conserva la voz original en la segunda escena». También funciona “Make it more intimate, include more photographs and keep the original voice in the second scene.”

El director propone hasta tres fotos. Primero busca sitio entre las fotos del álbum y conserva al menos 2,4 segundos para leer cada imagen. Si no encuentra sitio, puede ilustrar una grabación larga con el micrófono activo. Mantiene a la vista las conversaciones detectadas, los gestos marcados y la voz que has pedido destacar. Si quieres ilustrar una toma concreta, puedes elegir una grabación de al menos dos segundos y pedir la foto por su número. Revisa la relación entre las imágenes al comparar la prueba. [Ejemplo con las fotos elegidas](validation/photo-choice.md)

La prueba íntima suaviza las transiciones entre actos y baja la pista musical al menos 18 dB durante las grabaciones. En la exportación también suaviza los sonidos ambientales fuertes donde no detectó voces ni risas. En **Montaje** puedes desactivar **Suavizar el ambiente al exportar**. Comprueba el resultado en el MP4.

Para suavizar toda una grabación, elige **Nivel original de esta toma** en **Montaje → Ajuste fino y sonido de la toma**. Prueba −6 o −9 dB y escucha las dos transiciones. Selecciona 0 dB para recuperar el nivel previo. También puedes pedir «Baja el sonido original de la toma 31 en 9 dB» o «Lower the original sound of shot 31 by 9 dB». Se atenúan todas las voces y el ambiente de esa toma. No se separa la voz del ruido. La reducción se suma al ajuste de micrófono de toda la película. Si proteges una toma, también bloqueas este ajuste individual. Los controles generales siguen afectando a todo el montaje.

Al comparar o editar oyes el nivel antes de la mezcla final. Heirloom comprueba el volumen del MP4 y deja como máximo medio decibelio de ajuste general al aplicar una reducción puntual. Si la toma domina la película, puede resultar imposible conservar el nivel de las demás grabaciones y cumplir el volumen de entrega. En ese caso se mantiene la exportación anterior. Prueba −6 dB o recupera 0 dB en la toma, guarda y vuelve a exportar.

Para elegir tú la imagen, selecciona la toma en **Montaje → Ajuste fino y sonido de la toma**. Activa **Sonido original** y cambia **Foto sobre la voz**. Elige **Solo el vídeo** para volver a la imagen original o para silenciar el micrófono. **Deshacer** y **Rehacer** recuperan la toma que estabas editando.

En el chat local, elige una toma con voz y abre **Elegir una foto**. La miniatura escribe la petición. Tú decides cuándo enviarla. El número corresponde al catálogo del proyecto, que también incluye vídeos. «Pon la foto 6 en la toma 2» y «Quita la foto de la toma 2» permiten probar otra imagen o descubrir el vídeo. Si pides «Añade fotos a la secuencia», el director busca un grupo largo de fotos y reparte el mismo tiempo entre más imágenes. Las grabaciones conservan su posición.

Al comparar, se conserva el instante de la película, aunque cambie el número de toma. **Siguiente cambio** recorre tramos distintos. Si la imagen de la propuesta ya es otra o esa parte desapareció, selecciona la toma que quieres editar o vuelve a **Propuesta**. Mientras miras la versión guardada no puedes aprobar la nueva.

Para dejar que el sonido del lugar cierre la película, prueba «Un final más tranquilo». La música baja poco a poco antes de una pausa musical en los últimos segundos. Si todo el cierre ya está sin música, se mantienen los niveles de las escenas anteriores. La grabación continúa sola. «Recupera la música del final» quita ese ajuste. El mismo control está en **Montaje**. La normalización de la película completa puede cambiar ligeramente el nivel de las voces.

## Elegir la respuesta al revisar una foto

Pide «Pon la foto c89 en la toma 15» con los números de tu proyecto. Si el único cambio es añadir, sustituir o quitar la foto sobre una grabación y se detectó una respuesta completa sin otra protección activa, elige **Elegir la respuesta al revisar**. **Pasar a revisión** sigue disponible para probar solo el cambio de foto.

En **Propuesta pendiente**, mira la foto y comprueba si se tomó el mismo día. ¿Podría parecer que habla la persona que aparece en ella? Usa **Ir al momento** para comparar esa imagen con la grabación. Pulsa **Oír original** y elige una respuesta. Activa **Incluir el contexto audible antes y después** si también quieres conservar ese margen. Al cambiar el margen, vuelve a elegir. En la comparación puedes ir al principio de la respuesta elegida.

**Proteger y exportar** guarda la foto y la voz juntas en una sola versión. Si estás viendo la versión guardada, vuelve a **Propuesta** antes de aprobar. Puedes **Descartar** sin tocar la película anterior. Si no hay ninguna respuesta completa disponible para esta revisión, descártala y escucha el vídeo en **Montaje**.

[Ensayo con una foto de otra visita](validation/answer-review.md)

## Frases para probar

El modo local reconoce instrucciones concretas. Para combinar hasta ocho, separa los cambios con punto y coma. Entrecomilla un título si contiene esa puntuación.

| Objetivo | Petición |
| --- | --- |
| Escuchar la grabación sin la pista | «Toma 2 solo voz» |
| Bajar la música cuando se oye el sonido original | «Baja la música 18 dB» |
| Mover una toma y ajustar su duración | «Mueve la toma 2 al inicio; alarga la primera toma en 0,5 segundos» |
| Conservar la duración al mover un fragmento dentro del vídeo | «Desplaza la toma 2 -6 fotogramas» |
| Comenzar y terminar con gestos del catálogo | «Empieza con una sonrisa y termina con el abrazo» |
| Probar una transición y un tono | «Color cálido; encadenado suave» |
| Añadir rótulos | «Título: Primer día; crédito: Las tres hermanas» |
| Comprobar la duración y el sonido | «¿Cuánto dura la película?» |

Un aviso sobre una conversación incompleta o delicada requiere escuchar la fuente en **Montaje**. El director evita abrir automáticamente ese micrófono. La detección puede equivocarse. Revisa la película y los subtítulos antes de compartirlos.

## Usar tu propia clave

**Mis proyectos → Conexiones → Director por chat** permite guardar por separado las claves del chat con Gemini y OpenAI en el Llavero de macOS. Pega la clave únicamente en el diálogo nativo de macOS. Para una instalación desde el repositorio también puedes definir `HEIRLOOM_AGENT_GEMINI_API_KEY` o `HEIRLOOM_AGENT_OPENAI_API_KEY` en el archivo local `.env` y reiniciar Studio. El entorno tiene prioridad sobre el Llavero. No guardes claves en Git ni en el chat.

En el chat, selecciona **Gemini** (`gemini-3.5-flash-lite`) u **OpenAI** (`gpt-6.1-terra`). Si ya tienes Gemini para el análisis, puedes autorizar el uso de esa misma clave en el chat. La clave específica del director no habilita el análisis de tu biblioteca.

- Cada turno remoto requiere elegir el proveedor y tener activa la autorización de envío. Cerrar el diálogo, cambiar de proveedor o cambiar la fuente de la clave retira esa autorización. Cambiar de proveedor o de clave separa también el contexto.
- El servidor envía tu mensaje y hasta tres de tus mensajes anteriores de ese contexto. Incluye el número de tomas, duración total, posición elegida y, para algunas tomas, duración y presencia de audio, micrófono y música. No adjunta imágenes, grabaciones, archivos, transcripciones, títulos ni nombres de proyecto. Cualquier dato que escribas en el mensaje se comparte.
- Hay como máximo una solicitud por turno, sin reintento automático. Cancelar interrumpe la espera. El proveedor puede cobrar lo ya recibido. El chat muestra los tokens comunicados por el proveedor en ese turno. No se agregan al presupuesto del análisis inicial. Verifica los cargos en tu cuenta.
- Las dos conexiones convierten la petición en operaciones limitadas. El editor valida esas operaciones y calcula el montaje localmente. Si el proveedor no responde, puedes seguir en modo local sin perder la prueba anterior.

Si el proveedor no encuentra el modelo, el chat muestra el identificador que pidió. Comprueba el acceso de tu proyecto a ese modelo. También puedes cambiar a **Local** y seguir con tu borrador. Heirloom no envía tu petición a otro proveedor por su cuenta.

OpenAI [retiró `gpt-5-mini` el 11 de diciembre de 2026](https://developers.openai.com/api/docs/deprecations/). Su [reemplazo para la API Responses](https://developers.openai.com/api/docs/models/gpt-6.1-terra) admite salidas estructuradas. La disponibilidad y el coste dependen del proveedor y de tu cuenta. Las pruebas del repositorio usan un transporte simulado y comprueban el modelo solicitado, los límites y la respuesta ante un modelo que ya no está disponible.

## Compartir la edición con un agente

En navegadores con WebMCP, UI SDK ofrece las acciones `open`, `selectShot` (desde 1) y `prepareLocal` en el componente `heirloom-director`. Su estado contiene la revisión, el número de tomas y la posición elegida, con indicadores de disponibilidad, borrador y propuesta. El puente deja las claves, la autorización de envío, los mensajes y la aceptación fuera del componente. El agente solo prepara una prueba local cuando el chat está disponible, en modo local y sin texto en curso.

Para una herramienta externa, incluida una instalación sin WebMCP, usa la [guía MCP y CLI](agentes-cli.md). El modo predeterminado es de lectura. Con `--propose-only` un agente puede dejar una propuesta y la persona puede aprobarla en la pantalla del proyecto. Con `--write` también puede aceptar y exportar.

## Comparar una versión más corta

«Haz una versión más corta sin perder los momentos importantes» conserva todas las imágenes. Acorta hasta medio segundo algunas fotos del interior de cada acto y deja al menos tres segundos por foto editada. Puede aplicar el mismo margen a un fragmento de vídeo si la toma anterior ya contiene sus fotogramas del mismo original. También funciona “Make a shorter version without losing the important moments.”

«Quita las tomas repetitivas» o “Remove the repetitive shots” busca coincidencias **con la toma anterior que se conserva en el mismo acto**. Para un vídeo comprueba la huella del archivo y el intervalo original. Para fotos también puede sugerir quitar una imagen con una firma visual muy parecida. Dos fotos parecidas pueden mostrar gestos distintos. Puedes proteger la que quieres conservar en **Montaje**. El director mantiene las tomas con micrófono abierto, conversación, risa o gesto marcado, las fotos sobre grabaciones, las pausas musicales, las fotos de más de cuatro segundos y los extremos de cada acto. Una versión guardada puede incluir una pausa de tres o cuatro segundos sin indicar quién eligió esa duración. Protege esa toma si quieres mantener el tiempo exacto. Si el director no encuentra una opción, conserva la versión actual.

«Haz una versión más corta y menos repetitiva» combina ambas operaciones en una prueba. Si no encuentra una repetición que pueda quitar, puedes pedir solo la versión más corta.

El chat identifica cada toma por su número antes de la petición y los fotogramas que retiraría. En **Comparar cortes y sonido** elige el recorte. **Ver fragmento retirado** lleva al primer fotograma afectado de la versión guardada. **Ver unión en la propuesta** lleva al corte correspondiente de la película más breve. Puedes deshacer la prueba antes de pasarla a revisión. Una frase posterior puede referirse a números distintos después de retirar tomas. Pide los cambios de tomas concretas en otro turno.

Un agente externo que solicite cualquiera de estas dos propuestas necesita `--labels` y `--transcripts`, porque la selección usa los intervalos de voz y los gestos marcados. El chat con clave propia calcula las coincidencias y los recortes en el equipo.

## Si una foto parece señalar a quien habla

En **Montaje → Respuesta familiar**, abre la respuesta que te enviaron junto a la edición correspondiente. Si la marca **Conservar** cae en una foto que cubre parte de la respuesta protegida, elige **Comparar imágenes → Oír la respuesta**. Alterna entre **Con la foto** y **Solo cámara** con las flechas. La voz sigue sonando. Para volver al instante que te señalaron, pulsa **Pausar en la marca**.

Si prefieres la cámara, **Probar sin la foto** cambia esa toma en el borrador. Puedes deshacerlo. Si la comparación exigiría más de 15 segundos, puedes probar el cambio directamente. Consulta la [prueba con las dos imágenes](validation/picture-audition.md).

## Dejar una risa sin música

En **Montaje**, elige la toma y comprueba que se oiga **Sonido original**. Abre **Ajuste fino y sonido de la toma → Pausar la música en un fragmento**. Sitúa el cursor en el primer fotograma y pulsa **Marcar inicio**. Avanza hasta el último que quieras dejar sin música y pulsa **Pausar hasta aquí**. Los dos extremos quedan incluidos.

Pulsa **Escuchar la pausa con contexto** para oír la entrada y la vuelta de la música. La pausa sigue a la grabación aunque muevas el corte. Si quitas la música de toda la toma, la pausa queda guardada para cuando la vuelvas a activar. Cada tramo continuo admite una pausa. Puedes reemplazarla, quitarla o deshacer el cambio. Si protegiste una respuesta, comprueba que la pausa respete también el principio y el final de sus palabras. [Prueba con una grabación real](validation/music-passage.md).

## Volver a oír la voz de la primera película

Si el primer montaje conservó las imágenes y dejó la voz fuera, abre el aviso de **Clips** y escucha el original. Si aparece **Probar el sonido en Montaje**, revisa el tramo y cuánto se alargará la película. Pulsa **Escuchar la prueba** y reproduce con sonido. La propuesta mantiene la grabación continua y quita la música de ese tramo.

Con **Usar en el borrador** puedes probarlo y deshacerlo. La primera película se conserva al exportar la nueva. Si ya hay otra decisión pendiente, falta una parte de la grabación o la voz es privada, la prueba puede quedar fuera de las opciones. [Ensayo con dos ediciones](validation/first-recording.md).

## Probar otra foto sin cambiar la duración

En **Montaje**, selecciona una foto y pulsa **Comparar fotos**. Mira ambas expresiones a tamaño completo. **Esc** conserva la que tenías. **Usar en esta toma** deja la alternativa en el borrador. Puedes deshacerla antes de guardar. Escucha de nuevo la llegada a la foto para decidir si quieres conservar el cambio.

Studio ofrece fotos que caben en el mismo tiempo y que aún no aparecen en el montaje. Si la imagen está protegida, atraviesa una división entre actos o acompaña una voz como plano de recurso, la comparación individual no está disponible. Consulta [la prueba del cierre](validation/choose-ending.md).

También puedes pedir **«Termina con la foto 3»** o **«Cambia la foto de la toma 3 por la foto 4»**. El número de foto corresponde al álbum. El de toma indica su lugar en la película. Compara las dos imágenes y escucha el mismo pasaje antes de aceptar. El Director respeta las protecciones. Al volver a la foto inicial, una propuesta que ya no cambia la película deja de estar disponible para aprobación.

### Mantener el ambiente bajo la última foto

En **Montaje**, termina con una foto de entre medio segundo y seis segundos. En la toma anterior conserva la grabación y quita la música. Si queda suficiente ambiente sin usar, busca **Sonido de la última foto**. Primero pulsa **Escuchar el cierre actual**. Luego prueba **Escuchar la prueba**. La grabación continúa exactamente donde se cortó la imagen. La música queda en silencio y el fundido pasa al final.

Escucha hasta el final por si se oye una conversación que el análisis pasó por alto. Elige **Usar en el borrador** solo si te gusta lo que oyes y quieres incluirlo. Puedes deshacerlo. **Quitar la continuación y recuperar la música** devuelve a la foto su sonido anterior. Si la prueba ya no corresponde a esos archivos o al montaje actual, vuelve a escucharla. El director no puede aprobar esa decisión por ti.
