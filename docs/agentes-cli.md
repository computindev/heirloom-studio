# Heirloom Studio desde un agente local

La CLI JSON y el servidor MCP usan la biblioteca y la cola del estudio. Puedes consultar proyectos y revisar propuestas sin abrir un navegador. El proceso del agente usa exclusivamente la entrada y salida estándar. No abre puertos ni guarda conversaciones.

Desde la raíz del repositorio, con Node 24 y las dependencias instaladas, prueba la lectura con estas órdenes.

```sh
pnpm --silent agent capabilities
pnpm --silent agent projects
pnpm --silent agent sources
```

Mantén un solo worker activo para procesar análisis y exportaciones. `pnpm dev` ya lo incluye. Si solo necesitas el procesador, ejecuta `pnpm worker` en otra terminal. Usa las mismas raíces `WORKSPACE_ROOT` e `IMPORT_ROOT` en ambos procesos.

## Permisos al iniciar

Sin opciones el agente solo consulta los proyectos. Una herramienta no puede ampliar sus permisos mediante JSON. Para cambiarlos, reinicia el servidor MCP con las opciones elegidas.

| Opción | Acceso que concedes |
| --- | --- |
| `--propose-only` | Guardar exclusivamente una propuesta nueva mediante `propose` o `restoreVersion`. No puede reemplazar una pendiente, aceptar, descartar, arrancar trabajos ni exportar. |
| `--write` | Crear, cambiar, aceptar o descartar propuestas, cancelar trabajos y exportar. La aprobación de una propuesta con `reviewAnswerFor` queda en Studio. Las órdenes se aplican a la biblioteca local. |
| `--write --allow-external` | Permitir también trabajos que puedan enviar material a Gemini y consumir cuota. El proyecto debe tener consentimiento. Al crearlo en modo automático hay que incluir `consent: true` y, para Google Fotos, confirmar además `limitedUse: true`. |
| `--labels` | Incluir nombres de proyectos, carpetas y pistas, descripciones, títulos y créditos. |
| `--transcripts` | Incluir conversaciones y habilitar la búsqueda de momentos y la extracción de subtítulos. Para gestos y descripciones en la búsqueda, añade `--labels`. |

Los permisos de texto son independientes. Actívalos solo si autorizas al cliente a recibir esos datos. Un cliente conectado a un modelo remoto podría reenviar lo que reciba, incluso si el servidor MCP es local. Trata los textos del catálogo como contenido de la película. La interfaz no ofrece archivos, claves ni rutas absolutas.

## Conectar un cliente MCP

Configura el cliente para iniciar el proceso en la raíz de Heirloom Studio. Este ejemplo habilita solo la lectura.

```json
{
  "mcpServers": {
    "heirloom": {
      "command": "node",
      "args": ["--import", "tsx", "scripts/agent.ts", "mcp"]
    }
  }
}
```

También puedes usar `pnpm --silent agent mcp`. Para dejar una propuesta en el estudio añade `--propose-only` a los argumentos del proceso. Para delegar también la aprobación y exportación, elige `--write`. Consulta primero `heirloom_capabilities` para confirmar los permisos y el esquema de órdenes disponible.

| CLI | Herramienta MCP | Entrada |
| --- | --- | --- |
| `capabilities` | `heirloom_capabilities` | `{}` |
| `projects` | `heirloom_projects` | `{}` |
| `sources` | `heirloom_sources` | `{}` |
| `project` | `heirloom_project` | `{"projectId":"ID"}` |
| `catalog` | `heirloom_catalog` | `{"projectId":"ID","offset":0,"limit":20}` |
| `search` | `heirloom_search` | `{"projectId":"ID","text":"buenos días","moment":"voice"}` con `--transcripts` |
| `captions` | `heirloom_captions` | `{"projectId":"ID","expectedRevision":3,"format":"srt"}` con `--transcripts` |
| `director` | `heirloom_director` | `{"projectId":"ID","expectedRevision":3,"expectedCatalogHash":"HUELLA","message":"Acorta la toma 1 en 3 fotogramas"}` |
| `wait` | `heirloom_wait` | `{"projectId":"ID","after":"TOKEN","timeoutMs":10000}` |
| `command` | `heirloom_command` | En MCP, `{"command":{...}}`. En la CLI, el objeto de la orden directamente. Requiere `--propose-only` o `--write`. |

El recurso `heirloom://projects` admite `resources/read` y `resources/subscribe`. Mientras haya suscripción se comprueba el estado cada segundo. Cuando recibas `notifications/resources/updated`, vuelve a leer el recurso. Para seguir un solo proyecto, usa `wait` con el último `stateToken`. Devuelve `changed: false` al agotar la espera, de hasta 30 segundos. Interrumpir la espera conserva el trabajo en curso.

## Probar una historia antes de exportar

En una orden `create` usa `mode: "manual"`, `photos: true`, `discover: true`, `protectVoices: true` y `targetFrames: 5400` para tres minutos. Con Whisper instalado puedes añadir `interpretDialogue: true` y `speechLanguage: "es"` o `"en"`. Consulta la biblioteca antes de elegir `folderId` y `musicId`.

Una ejecución terminada con `stories` espera tu elección. En `project` revisa los actos de cada alternativa. Copia el identificador de la historia elegida, el de la ejecución y la revisión actual. Por ejemplo, envía este objeto por la entrada estándar de `pnpm --silent agent command --write`.

```json
{"action":"chooseStory","projectId":"ID","expectedRevision":1,"commandId":"seleccion-01","storyId":"HISTORIA","runId":"EJECUCION"}
```

Si una historia de ambiente devuelve `canReduceWind: true`, ofrece escuchar ambas mezclas en Studio. Solo si la persona quiere filtrar los graves, añade `"reduceWind":true` a `chooseStory`. Cuando la opción está desactivada se omite el campo. Una grabación puede contener palabras que el detector pasó por alto. Pide revisar el sonido antes de compartir. En una edición filtrada verás `finish.reduceWind`. Al recortar, quitar sonido o proteger parte de la toma, compara de nuevo la mezcla sin filtro.

Si la persona ya comparó las imágenes y eligió otra foto para esa historia, añade `"photoChoices":[{"cutId":"0-0","clipId":"FOTO"}]` a la orden. Usa el `cutId` de la toma de la historia y consulta en `catalog` el identificador de la foto elegida (por ejemplo, `c2` para «Foto 2»). Cada sustitución requiere una foto parecida que no aparezca ya en la historia, tampoco sobre una voz. La duración y el sonido se mantienen. Sin una elección expresa, omite el campo.

El comando requiere la ejecución que generó las historias. Una segunda elección con una ejecución antigua se rechaza. Si hay `frameProgress`, los campos `done` y `total` son fotogramas de la etapa actual. El valor puede reiniciarse al pasar de exportar a verificar. Antes de entregar el resultado confirma que `output.current` sea verdadero y que el estado sea `succeeded`.

Una toma puede tener `cutawayPhotoId` cuando la foto aparece sobre la grabación. Conserva ese campo al proponer otros cambios. Para retirar la imagen puedes pedir «Quita la foto de la segunda escena». La voz sigue activa. La propuesta íntima también puede incluir `finish.softenAmbience`.

## Tomas protegidas

Consulta `project.keptMoment` y `project.proposal.keptMoment` si existen. El campo `shot` indica la primera toma que contiene el momento, contando desde 1. Identifica el pasaje por `clipId` y el intervalo original `[inFrame, outFrame)`. La posición `[movieInFrame, movieOutFrame)` puede cambiar. Ambos relojes usan 30 fps. La respuesta incluye la mezcla y la foto elegida. El permiso para leer texto privado se concede por separado.

Una selección de 60 a 150 con `keepOriginalAudio: true` y `muteMusic: true` exige los 90 fotogramas seguidos con micrófono y sin música. Si propones empezar en 61, recibirás `kept_moment`. Conserva el pasaje y recorta una toma vecina. Una revisión con `versions[].protectedConflict: true` se puede ver, pero recuperarla como propuesta alteraría la selección.

Solo se puede cambiar la protección al [guardar en Studio](director.md#proteger-una-toma) o mediante `save` con `--write` y permiso del propietario. Incluye `"keepShot": 2` para proteger la segunda toma de `draft.acts`, contando desde el primer acto. Usa `"keepShot": null` para liberarla. En ambos casos pasa también `expectedCatalogHash`, la revisión y el identificador de la orden. Si omites tanto `keepShot` como `keepAnswer`, se conserva la elección actual. Estos campos van fuera de `draft`. El servidor calcula la huella del original y la mezcla. Una propuesta por sí sola conserva la protección y deja la exportación pendiente.

Cuando el propietario protege [la respuesta completa](director.md#proteger-la-respuesta-y-cambiar-la-imagen), `keptMoment.answer` contiene los límites de la conversación y `mixChanges` registra los cambios de nivel y de pausa musical. La protección exterior puede abarcar algo más de tiempo. Conserva todo el intervalo en orden, con sus cambios de mezcla. Puedes sustituir la foto sobre la voz. Si recibes `kept_moment`, deja intacto el sonido y vuelve a proponer los cambios visuales.

La lectura de la protección elegida muestra tiempos de edición. Omite palabras y huellas de los originales. `keepAnswer` en una orden `save` requiere la selección completa vinculada a la fuente y al catálogo, y excluye `keepShot`. No deduzcas la huella a partir de los identificadores. Para elegir otra respuesta, usa la escucha local en Studio.

### Pedir a la persona que elija la voz

1. Lee `project` sin solicitar textos. Pide a `director` un solo cambio de foto sobre una toma con sonido original. Usa la misma revisión y huella del catálogo. Comprueba que la prueba cambia únicamente el campo `cutawayPhotoId` de la toma elegida y que no haya una protección anterior.
2. Añade a la orden `propose` el campo `reviewAnswerFor` con el `cutId` de esa toma guardada, por ejemplo `"reviewAnswerFor": "0-14"`. Va fuera de `draft`. Omite `finish`. Envía la propuesta mediante `command --propose-only` o `heirloom_command` con el mismo permiso.
3. Vuelve a leer `project`. Muestra a la persona la ruta relativa `proposal.ownerReview.href` para abrirla en su Studio. La presencia de la solicitud no confirma que haya una conversación. Un agente con `--write` que intenta aprobarla recibe `pending_proposal` y `recovery.ownerReview`. La persona debe [elegir la respuesta en Studio](director.md#elegir-la-respuesta-al-revisar-una-foto) o descartar la propuesta. Un descarte invalida el enlace aunque la revisión del proyecto siga igual.
4. Tras la aprobación, lee `project.keptMoment` y la salida verificada. El momento guardado identifica el intervalo y su mezcla. No transmite una transcripción. Si el cliente solo debe proponer, concédele únicamente `--propose-only`. Un cliente con escritura conserva sus demás permisos.

## Buscar y subtitular

`search` devuelve coincidencias con tiempos relativos a cada clip original. Filtra con `text`, `media`, `usage`, `pending`, `order` o `moment`. Los momentos incluyen `voice`, `transcript`, `laughter`, `gestures`, `sonrisa` y `abrazo`. Usa `nextOffset` como `offset` y conserva `catalogHash` en la siguiente página. Las descripciones ocultas quedan fuera de la búsqueda.

`captions` devuelve los diálogos completos audibles en la exportación verificada de la revisión actual. Los tiempos corresponden a la película. Si falta una exportación vigente o no hay diálogos aptos, devuelve `total: 0`. El formato predeterminado es `json` con un arreglo `cues`. Con `srt` o `vtt`, lee la cadena `content`. El filtro opcional `text` limita el resultado a las líneas coincidentes.

## Preparar una edición sin guardarla

Consulta `project` y copia `revision` y `catalogHash` en los campos de control. La herramienta `director` interpreta hasta ocho instrucciones locales separadas por punto y coma. El campo opcional `shot` selecciona la toma de referencia, empezando por 1.

```sh
pnpm --silent agent director <<'JSON'
{
  "projectId": "ID",
  "expectedRevision": 3,
  "expectedCatalogHash": "HUELLA",
  "message": "Acorta la toma 1 en 3 fotogramas; mueve la toma 2 a la 3"
}
JSON
```

Revisa las operaciones y el borrador de la respuesta. El director funciona sin conexión y genera una orden `propose` completa con un identificador nuevo. Conserva el acabado al omitir `finish`. Si modificar el acabado exige incluir títulos o créditos, usa `--labels`. El proceso no consulta modelos externos ni guarda una conversación.

Pedir una voz o una risa en una escena requiere `--transcripts`. Para elegir un gesto, reorganizar por contenido o aplicar una sugerencia automática, activa también `--labels`. Estas operaciones pueden identificar el lugar exacto de un evento aunque la respuesta solo muestre los cortes.

Entrega el objeto `command` de la respuesta a `pnpm --silent agent command --propose-only` por la entrada estándar. En MCP, envíalo a `heirloom_command` dentro de `{"command":...}`. Esto deja una propuesta para revisar en el estudio. Aceptarla es un paso posterior.

Para recuperar cortes y acabado de una edición anterior, elige una revisión de `project.versions`. Por ejemplo, la orden `{"action":"restoreVersion","projectId":"ID","commandId":"recuperar-1","expectedRevision":3,"revision":1}` crea una propuesta con `proposalSource: "history"`. Se mantiene la pista actual. Una versión sin acabado restaura los valores predeterminados, incluidos los títulos vacíos. Revisa la propuesta antes de aceptar o descartar.

### Escuchar el paso a la última foto

En `director`, pide «Mantener la música baja al pasar a las fotos» o «Keep the piano low over the last photo». La propuesta de cierre tranquilo conserva la grabación y los cortes. Comprueba `proposal.finish.quietEnding` y `proposal.finish.photoEnding`. Las versiones anteriores sin el segundo campo conservan su mezcla. «Recupera la música del final» quita el cierre tranquilo y mantiene las pausas.

Se necesita una foto o una serie de fotos en el cierre con música, justo después de una toma de ambiente analizada y con micrófono activo. El ajuste se oye cuando esa toma tiene sonido y la salida no lleva ya una reducción de ambiente. Si la solicitud no encaja en el montaje, revisa las tomas antes de proponer otro ajuste. Usa la comparación de Studio para oír la transición antes de aprobar.

### Elegir un tramo de la grabación

En una película continua de un vídeo más largo sin pista de audio, fotos intercaladas ni toma protegida, `project.recordingWindow` muestra el inicio actual, la duración y el último inicio permitido en fotogramas a 30 fps. Si hay una propuesta pendiente o un trabajo en curso, revísalo antes de mover el tramo.

Envía a `director` una petición independiente como «Empieza la grabación en 1:09,40» o «Start the recording at 69.4 seconds». La operación `passage` mueve las tomas juntas a partir del fotograma 2082 y conserva sus duraciones. Es un tiempo absoluto del original. Para desplazar una sola toma se mantiene `slip`. Compara la primera y la última imagen en Studio antes de aprobar el cambio.

## Revisar una propuesta desde la CLI

La CLI recibe un objeto JSON por la entrada estándar o como último argumento. Sustituye los identificadores, la revisión y el corte por los de tu proyecto. Para datos privados usa la entrada estándar y evita incluirlos en el historial del intérprete de órdenes.

```sh
pnpm --silent agent project '{"projectId":"ID"}'
pnpm --silent agent catalog '{"projectId":"ID","alias":"c1"}'
pnpm --silent agent command --write <<'JSON'
{
  "action": "scene",
  "projectId": "ID",
  "expectedRevision": 3,
  "commandId": "ejemplo-escena-1",
  "cutId": "0-0",
  "instruction": "otra toma con más movimiento"
}
JSON
pnpm --silent agent project '{"projectId":"ID"}'
```

Compara `acts` y `finish` con `proposal.acts` y `proposal.finish`. Los intervalos usan fotogramas a 30 fps y excluyen `outFrame`.

En el catálogo, `frames` indica la duración física. Al preparar un corte usa `editableFrames ?? frames` como límite. Una foto sin sonido con máster compatible permite 180 fotogramas (6 s) aunque su copia de reproducción tenga 120. Los vídeos conservan su duración original. Las notas privadas y las conexiones entre años quedan fuera de las herramientas del agente, incluso con `--labels --transcripts`.

Si apruebas el cambio, usa el identificador exacto de la propuesta revisada.

```sh
pnpm --silent agent command --write <<'JSON'
{
  "action": "accept",
  "projectId": "ID",
  "expectedRevision": 3,
  "commandId": "ejemplo-aceptar-1",
  "proposalId": "PROPUESTA"
}
JSON
```

- `discard` descarta la propuesta con su `proposalId`. `cancel` y `retry` requieren el `runId` visto por el cliente.
- `catalog` devuelve hasta 50 clips por página. Usa `nextOffset` y `catalogHash` para continuar en el mismo catálogo. El alias `c1` identifica el primer clip de esa lista. Envía el `clipId` completo en las órdenes.
- `create` emplea `folderId` y `musicId` de `sources`. Elige una duración con `targetFrames`. Para un montaje local usa `mode: "manual"`.
- Si el material distinto o la pista no alcanzan para el primer montaje, `project` y `wait` pueden devolver `shorterTargetFrames`. Propón ese valor a la persona. Con su autorización, envía `shorterTarget` con ese número de fotogramas como `targetFrames`, una orden nueva y la revisión actual. Se conservan los permisos del proyecto. El modo automático puede iniciar análisis de pago.
- `edit` y `save` crean una revisión y exportan. `qa` revisa fotogramas, `render` exporta de nuevo y `music` cambia de pista. Si aparece `canAssembleLocally: true`, `localAssembly` permite terminar el primer montaje con el análisis guardado.
- El campo `commandSchema` de `capabilities` procede del mismo contrato Effect que valida las órdenes. Al enviar un borrador conserva solo los campos de corte admitidos. Omite `finish` para mantener los títulos y el acabado actuales.

Cada orden requiere un `commandId` único. Si pierdes la respuesta, repite el mismo JSON con el mismo identificador para obtener el recibo original. Si cambias la orden, genera otro identificador. Un recibo confirma que se registró la orden. Revisa `status`, `output.current` y `output.verified` antes de dar la película por terminada.

## Recuperar una edición interrumpida

La CLI devuelve `ok: false` y código de salida 1 si falla. MCP devuelve el mismo error en `structuredContent` y marca `isError`. Si `capabilities.recoveryVersion` es 1, los resultados de `director` y los rechazos de `command` incluyen `recovery`. Los campos `error.code` y `error.message` siguen disponibles. Para decidir qué hacer, usa `recovery.next.kind` y los indicadores `readProject` y `askHuman`.

| `next.kind`                                  | Paso recomendado                                                                                                                                                                                                                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `open_place_history` | Muestra el enlace de `nextStep.href` para comparar lugares en Studio. Espera la confirmación de la persona antes de abrirlo. La propuesta en preparación queda intacta. |
| `clarify_request`                            | Pide a la persona que indique el ajuste o la toma. Formula una instrucción completa con la toma elegida.                                                                                                                                                                              |
| `revise_request`                             | Ajusta el parámetro de la edición o elige otra toma dentro de lo autorizado.                                                                                                                                                                                                          |
| `leave_as_is`                                | La edición ya tiene ese ajuste. Termina sin enviar una orden.                                                                                                                                                                                                                         |
| `review_draft`, `review_partial_draft`       | Muestra el borrador y pide confirmación antes de enviarlo. Si quedan peticiones sin confirmar, acláralas o pregunta si sirve la parte preparada. `operations` enumera las operaciones interpretadas. Compara `command.draft` con la edición guardada para ver qué quedó en la prueba. |
| `review_proposal`                            | Lee el proyecto y muestra la propuesta pendiente. La persona decide qué hacer con ella.                                                                                                                                                                                               |
| `read_project`, `preserve_moment`            | Lee el proyecto. Comprueba la revisión, el catálogo, la propuesta y el trabajo antes de preparar otro cambio. Si hay un momento protegido, conserva su intervalo y su mezcla.                                                                                                         |
| `wait_for_job`                               | Lee el proyecto y usa su `stateToken` con `wait` si el trabajo sigue activo.                                                                                                                                                                                                          |
| `list_projects`, `list_sources`              | Consulta `projects` o `sources` para elegir un identificador disponible.                                                                                                                                                                                                              |
| `check_capabilities`, `check_input`          | Consulta `capabilities` y corrige la orden dentro de los permisos actuales.                                                                                                                                                                                                           |
| `review_command_id`                          | Comprueba qué orden recibió ese identificador y lee el proyecto antes de decidir. Conserva el mismo identificador solo al recuperar el recibo de una orden idéntica.                                                                                                                  |
| `requires_authorization`, `review_in_studio` | Detén el intento y pide a la persona que revise el permiso o el impedimento en Studio.                                                                                                                                                                                                |

`recovery.effect: "unchanged"` indica que esta petición dejó intactos el montaje guardado, la propuesta, la exportación y la cola. Con `"unknown"`, comprueba el estado antes de volver a enviar una orden. `recovery.project` muestra lo que se pudo observar al responder. Puede reflejar cambios de otro cliente. Revisa `proposalId` y `output`, que pueden ser `null`. Una salida anterior puede seguir disponible con `current: false`, `filePresent: true` y `verified: true`. `filePresent` comprueba que existe el archivo gestionado con datos y `verified` refleja el resultado registrado al exportar. Para otras versiones disponibles, consulta `project.versions`.

Cuando haya un destino `recovery.ownerReview`, muestra su `href` a la persona para que lo abra en su Studio local. `saved_edit` lleva al montaje guardado y `pending_proposal` a la propuesta exacta. Al consultar `project`, una propuesta vigente también ofrece `proposal.ownerReview`. Abrir el enlace no aprueba ni descarta cambios. Si caduca, consulta de nuevo el proyecto.

Si al proponer un corte recibes `review_in_studio` por el audio, deja a la persona revisar el original en **Montaje**. Conserva la voz y los permisos actuales mientras esperas. La respuesta es la misma si el corte interrumpe una conversación o incluye audio que requiere revisión. Si el montaje excede la duración de una pista importada, `revise_request` te permite plantear una versión más breve dentro de lo autorizado. Usa un `commandId` nuevo para una orden distinta.

Si llega otra propuesta con el mismo número de revisión, la CLI y MCP conservan la que ya está pendiente. El control se aplica al guardar, incluso con `--write` o con una orden directa como `scene`, `edit` o `music`. Para seguir, revisa el `proposalId` vigente con la persona y pide su decisión. Aceptar o descartar exige ese identificador. Una orden ya aplicada y repetida con su mismo `commandId` devuelve el recibo original. La cancelación de un trabajo sigue requiriendo su propio `runId`.

Si una toma pide una atenuación de 4 dB, recibirás `revise_request` y los niveles admitidos de 0, 6 o 9 dB. No cambies la intensidad sin la autorización correspondiente. Si la frase es ambigua, `clarify_request` pide aclarar la intención. Los mensajes de ayuda omiten el contenido del catálogo. Los borradores que devuelve `director` quedan en el cliente hasta que se envía una orden. Para una aclaración conserva allí el último borrador y vuelve a indicar la toma y el cambio completo. `director` comienza desde el montaje guardado y sigue requiriendo la revisión y el catálogo correspondientes. Una respuesta de recuperación solo orienta al cliente. Las órdenes de reintento, descarte, aceptación y exportación siguen siendo explícitas.

## Proponer una pausa en la música

Lee el proyecto, conserva la decisión del micrófono y parte del montaje completo. Por ejemplo, añadir `"musicPause": {"inFrame": 16, "outFrame": 22}` a una toma de `draft.acts` quita la música de los fotogramas 16 a 21 de la grabación original a 30 fps. La toma debe proceder de una grabación con audio. Si el tramo continuo está repartido entre actos, incluye el mismo intervalo de origen en cada parte. Conserva las pausas de los demás tramos. No cambies la toma protegida ni los fundidos que la afectan.

Envía `propose` con un `commandId` nuevo, `projectId`, `expectedRevision`, `expectedCatalogHash` y `draft` por la entrada estándar de `pnpm --silent agent command --propose-only`. Revisa la diferencia entre `proposal.acts` y `acts`. Para aceptar la propuesta hace falta autorización de escritura, su `proposalId`, la revisión esperada y otro identificador de orden. [Ensayo y límites](validation/music-passage.md).
