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
| `--write` | Crear, cambiar, aceptar o descartar propuestas, cancelar trabajos y exportar. Las órdenes se aplican a la biblioteca local. |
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

El comando requiere la ejecución que generó las historias. Una segunda elección con una ejecución antigua se rechaza. Si hay `frameProgress`, los campos `done` y `total` son fotogramas de la etapa actual. El valor puede reiniciarse al pasar de exportar a verificar. Antes de entregar el resultado confirma que `output.current` sea verdadero y que el estado sea `succeeded`.

Una toma puede tener `cutawayPhotoId` cuando la foto aparece sobre la grabación. Conserva ese campo al proponer otros cambios. Para retirar la imagen puedes pedir «Quita la foto de la segunda escena». La voz sigue activa. La propuesta íntima también puede incluir `finish.softenAmbience`.

## Protected shots

Read `project.keptMoment` and `project.proposal.keptMoment` when present. `shot` identifies the first contributing shot, counting from one. Match on `clipId` and the half-open source interval `[inFrame, outFrame)`. The corresponding `[movieInFrame, movieOutFrame)` can move between edits. Both clocks run at 30 fps. The local response includes the microphone, music and optional photo decisions. Reading it grants no access to private text.

For example, a protected recording from source frame 60 up to frame 150 with `keepOriginalAudio: true` and `muteMusic: true` needs all 90 frames in order, mic on and music off throughout. Proposing frame 61 as the new start fails with `kept_moment`. The current edit and publication remain in place. Leave the shot intact and shorten a neighbour instead. A pending historical edit must also honor today's choice.

Only a [Studio save](director.md#keeping-one-shot-across-edits) or delegated `save` with `--write` can change protection. To protect or replace it, include `"keepShot": 2` for the second whole shot in the submitted `draft.acts` across all three acts. To release, use `"keepShot": null`. Both require `expectedCatalogHash` from the current project, alongside the usual revision and command ID. Omission keeps the existing selection. The server derives its source fingerprint and mix. Never put these fields inside a draft. Proposal-only commands cannot change protection or start export.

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
- `edit` y `save` crean una revisión y exportan. `qa` revisa fotogramas, `render` exporta de nuevo y `music` cambia de pista. Si aparece `canAssembleLocally: true`, `localAssembly` permite terminar el primer montaje con el análisis guardado.
- El campo `commandSchema` de `capabilities` procede del mismo contrato Effect que valida las órdenes. Al enviar un borrador conserva solo los campos de corte admitidos. Omite `finish` para mantener los títulos y el acabado actuales.

Cada orden requiere un `commandId` único. Si pierdes la respuesta, repite el mismo JSON con el mismo identificador para obtener el recibo original. Si cambias la orden, genera otro identificador. Un recibo confirma que se registró la orden. Revisa `status`, `output.current` y `output.verified` antes de dar la película por terminada.

La CLI devuelve `ok: false` y código de salida 1 si falla. MCP devuelve el mismo error en `structuredContent` y marca `isError`. Si aparecen `catalog_changed`, `stale_revision`, `stale_proposal` o `stale_run`, vuelve a consultar el proyecto y revisa los cambios antes de decidir.
