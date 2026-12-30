# Heirloom Studio · Especificación del MVP para Codex

**Encargo** — Construye `heirloom-studio` como aplicación web local e independiente. Una persona elige una carpeta con 10–30 vídeos de teléfono y una pista MP3 o WAV. Obtiene un primer montaje en tres actos, corrige cortes puntuales y descarga un MP4 de 1080p sin aprender a usar una línea de tiempo.

**Prueba de producto** — Observa si el usuario quiere conservar el resultado después de tres correcciones o menos. Mide tiempo al primer borrador, cambios manuales, coste estimado de IA y tiempo de reexportación. Valida esta hipótesis con usuarios. Las pruebas técnicas se definen al final.

## 1. Instrucciones de ejecución

1. Lee las instrucciones del repositorio de destino y comprueba el estado del trabajo existente. Si partes de cero, crea `heirloom-studio/` como proyecto independiente. Consulta los seis repos de la sección 3 en modo de lectura.
2. **Antes de escribir la implementación**, presenta el árbol ajustado al repositorio, los contratos de datos y las firmas de los servicios. Identifica qué funciones y pruebas vas a portar y qué dependencias vas a reemplazar. Usa las secciones 3–5 como base. Continúa con la implementación sin esperar aprobación salvo que haya un bloqueo real.
3. Avanza en el orden de la tabla. Deja cada fase ejecutable y corre sus pruebas antes de continuar. Conserva los cambios del usuario. Documenta las decisiones y los resultados reales en el repositorio.
4. Si falta acceso a un archivo de referencia, registra el enlace pendiente y resuelve la parte independiente desde sus contratos y pruebas. Si faltan credenciales, usa proveedores de prueba identificados como tales. Informa por separado qué verificaste con binarios, modelos o medios reales.
5. Entrega código, pruebas, instrucciones reproducibles y limitaciones. No modifiques los repos de origen, publiques el proyecto ni envíes material personal a servicios externos durante el desarrollo.

| Fase | Alcance | Condición para cerrarla |
|---|---|---|
| 1 · Montaje local | Ingesta, trabajos persistentes, EDL manual, edición, QA básico y FFmpeg. | Sin claves de IA, montar dos clips de prueba en tres actos, cambiar un corte, cerrar el navegador y recuperar el nuevo MP4. |
| 2 · MVP automático | Catálogo multimodal, transcripción, eventos, ritmo, Director, ajuste visual, mezcla medida y las cinco rutas completas. | Procesar una carpeta de 10–30 vídeos, corregir el resultado y volver a exportar sin repetir la indexación. Probar tanto la ejecución local con respuestas grabadas como la integración real cuando esté configurada. |
| 3 · Segundo motor | Adaptador experimental Bloodshot y recuperación controlada con FFmpeg. | Misma suite de contrato, equivalencia comprobada con medios reales y registro del motor efectivo. Si falta evidencia, mantenerlo desactivado y señalar la prueba pendiente. |

Las fases 1 y 2 definen el MVP utilizable. Implementa la fase 3 de forma aislada para que su disponibilidad no condicione la exportación con FFmpeg. Quedan fuera del piloto R2, OTIO, publicación, multiusuario, campañas, edición multipista, despliegue remoto y paquetes compartidos nuevos.

## 2. Decisiones técnicas

- **Determinismo primero.** La IA extrae descripciones y eventos estructurados, transcribe y propone un borrador editorial. TypeScript calcula duraciones, posiciones, ajustes al pulso, envolventes de audio, validación y órdenes de render. FFmpeg realiza las operaciones audiovisuales. Nunca uses generación de imagen o vídeo para alterar los originales. Guarda las respuestas válidas para repetir una edición sin volver a invocar modelos.
- **Interfaz.** TanStack Start sobre Node.js 24, React 19, TypeScript estricto, Tailwind, Router por archivos, Query para caché y sondeo, Form para parámetros y cortes, Table para el catálogo. Usa pnpm, fija las versiones resueltas en el lockfile y conserva las convenciones del repositorio de destino.
- **Servidor.** Usa `effect@4.1.4` y `@effect/platform-node@4.1.4` como punto de partida reproducible, alineado con [biomasa-app][bio-pkg]. [fauna-internal][fauna-pkg] también usa v4. Usa `Context.Service`, `Layer`, `Schema`, `ChildProcess.make` de `effect/process` y `NodeServices.layer`. Evita mezclar las API v3 `Context.Tag`, `@effect/platform` y `Command.make` con este código.
- **IA.** Vercel AI SDK tras `AiService`. Gemini Flash para visión por defecto, modelo de razonamiento configurable para dirección y proveedor de transcripción con segmentos temporales. Deriva el JSON Schema del contrato Effect y vuelve a decodificar en el servidor. Evita mantener una segunda definición en Zod.
- **Medios.** FFmpeg y FFprobe locales. Salida inicial horizontal de 1920 × 1080, 30 fps constantes, H.264, yuv420p, AAC estéreo a 48 kHz y `faststart`. Objetivo inicial configurable de 30 s (900 frames). Encaja la imagen conservando proporciones y añade bandas cuando corresponda. Nunca estires ni recortes automáticamente una cara para llenar el plano.
- **Ejecución.** La web valida y registra órdenes cortas. Un proceso Node independiente consume trabajos persistentes en SQLite local. La API y el worker comparten la base de datos y el directorio de artefactos. El navegador puede cerrarse mientras se procesa el vídeo.

## 3. Mapa de reutilización por repositorio

Los enlaces apuntan a archivos en commits fijos de `computindev`. Las URL completas están al pie del Markdown fuente. Abre el código y sus pruebas antes de adaptar una pieza. Conserva en `docs/reuse.md` el origen, SHA, símbolo, destino, cambios y prueba asociada. Respeta las licencias aplicables. Limita las extracciones a lógica y pruebas necesarias. Evita dependencias de campañas, Remotion, MCP, Workers o bases de datos de los repos originales.

### artist-reel-engine

| Destino en Heirloom | Referencia de código | Qué conservar y qué cambiar |
|---|---|---|
| `ingest` | [FfprobeProber][probe] · [LocalFfmpegSourceAnalysis][local] · [prueba con MP4][probe-test] | Argumentos y lectura de streams. Sustituye la ejecución de procesos por Effect. Añade orientación, VFR y clips sin audio. |
| `media/visual.ts` | [sampleVisualEvidence y visualWindow][visual] · [pruebas][visual-test] | Distribuye muestras según cambios RGB. Evalúa el desenfoque por separado. |
| `media/rhythm.ts` | [PcmEnergyAccumulator][pcm] · [suggestAudioCut][snap] · [pruebas PCM][pcm-test] | Porta energía, ataques medidos, desempates y conservación del corte original. Mide la pista musical. [La rejilla de 120 BPM][grid] es estructural y no estima el tempo. |
| `editorial/bounds.ts` | [validateClipBounds][bounds] · [casos límite][bounds-test] | Trabaja en frames, sustituye los límites de campaña y elimina las palabras clave de conciertos. |
| `index` | [OpenAiCompatibleTranscriber][asr] · [pruebas de contrato][asr-test] | Normaliza segmentos y errores del proveedor. Distingue transcripción, voz y risa. |
| `render/verify.ts` | [evaluateOutputQuality][verify] · [evaluateEditorialAudio][intent] · [pruebas de salida][verify-test] | Reutiliza comprobaciones del archivo final y distinción entre intención y evidencia de audio. Añade LUFS y pico real. |
| Adaptadores y procesos | [contrato RenderEngine][engine-test] · [ciclo de vida de subprocesos][process-test] | Ejecuta la misma suite contra cada motor usando `RenderPlan`. Prueba cancelación y limpieza. |
| Dashboard y preview | [control de sondeo por revisión][poll] · [pruebas][poll-test] | Descarta respuestas tardías y detén el sondeo al alcanzar un estado terminal. Adapta los plazos a renders largos. |

### Otros cinco repositorios

| Repo | Archivos | Aplicación |
|---|---|---|
| `proedit-mcp-server` | [validateRangeWithinDuration][ranges] · [computeArcAlignment][arc] · [pruebas del arco][arc-test] · [compileEditorialFramework][editorial] | Unifica la validación con la de Reels. Adapta la puntuación de progresión a apertura, desarrollo y cierre familiar. Descarta las categorías comerciales de dolor, solución y CTA. |
| `fauna-internal` | [Server Functions][functions] · [serialización][serde] · [worker][worker] | Toma los patrones de entrada, salida y registro de trabajos. Implementa la persistencia local sin incorporar lógica de organización o agenda. |
| `fauna-internal` | [adaptador del AI SDK][ai] · [computeCostEstimateCents][pricing] | Adapta medición de consumo y límites por llamada. Configura modelos, precios y topes propios para imagen, audio y texto. |
| `family_time` | [src/router.tsx][router] | Integra Query con Router y SSR. Aísla la caché de cada solicitud. |
| `biomasa-app` | [effect-boundary.test.ts][boundary] | Porta la prueba que mantiene Effect fuera de los componentes React. Comprueba además que el cliente no importe módulos exclusivos de Node. |
| `show-graphics-renderer` | [motion-job-state.ts][states] | Adapta las transiciones válidas de trabajos a las cinco etapas de Heirloom. |

## 4. Estructura de partida

```text
heirloom-studio/
  src/
    router.tsx
    routes/
      __root.tsx
      index.tsx
      projects.$projectId.tsx                 # layout con Outlet
      projects.$projectId.index.tsx
      projects.$projectId.catalog.tsx
      projects.$projectId.director.tsx
      projects.$projectId.preview.tsx
      api.media.$projectId.$artifactId.ts
    components/
    schemas/{contracts,commands,manifest}.ts
    server/
      functions/{projects,runs,edits}.ts
      jobs/{db,queue,worker}.ts
      effect/
        services/   layers/   errors/
        pipeline/{ingest,index,direct,qa,render}.ts
      media/{probe,visual,rhythm,mix}.ts
      editorial/{bounds,snap,compile}.ts
      render/{ffmpeg,bloodshot,verify}.ts
  tests/{unit,integration,e2e,fixtures}/
  docs/reuse.md
  .env.example   .gitignore   README.md   pnpm-lock.yaml
```

En el árbol, las llaves agrupan varios nombres de archivo o directorio. Usa los nombres de rutas que correspondan a la versión instalada de TanStack Start. Mantén los cinco caminos públicos de la sección 8. Genera el árbol de rutas con el plugin del framework.

## 5. Contratos antes de implementar

### 5.1 Datos y tiempo

Usa estos bloques como punto de partida compilable. En `src/schemas/contracts.ts`, define esquemas, deriva tipos y reserva el valor `null` para una medición desconocida. Un arreglo vacío indica que el análisis se ejecutó sin detectar eventos.

```ts
import { Schema as S } from "effect"

const Id = S.NonEmptyString
const Frame = S.Natural
const Length = S.Int.check(S.isGreaterThan(0))
const Score = S.Finite.check(S.isBetween({ minimum: 0, maximum: 1 }))
const Engine = S.Literals(["ffmpeg", "bloodshot"])
const Segment = S.Struct({ inFrame: Frame, outFrame: Length, text: S.String })
const Events = S.NullOr(S.Array(S.Struct({ inFrame: Frame, outFrame: Length })))
const Clip = S.Struct({
  clipId: Id, sourceHash: Id, frames: Length, hasAudio: S.Boolean,
  proxyId: Id, keyframeIds: S.Array(Id).check(S.isBetweenLength(3, 5)),
  description: S.String, transcript: S.NullOr(S.Array(Segment)),
  voice: Events, laughter: Events,
  emotionScore: S.NullOr(Score), visualQuality: S.NullOr(Score)
})
export const Catalog = S.Struct({
  version: S.Literal(1), projectId: Id, fps: S.Literal(30),
  targetFrames: Length, clips: S.NonEmptyArray(Clip)
})
export const BeatGrid = S.Struct({
  musicHash: Id, method: S.Literals(["estimated", "manual", "none"]),
  confidence: S.NullOr(Score), beats: S.Array(Frame), onsets: S.Array(Frame)
})
const Pick = S.Struct({
  clipId: Id, inFrame: Frame, outFrame: Length, keepOriginalAudio: S.Boolean
})
const Cut = S.Struct({ ...Pick.fields, cutId: Id, locked: S.Boolean })
const DraftAct = S.Array(Pick).check(S.isMinLength(1))
export const Draft = S.Struct({ acts: S.Array(DraftAct).check(S.isBetweenLength(3, 3)) })
export const Edl = S.Struct({
  version: S.Literal(1), revision: Length, catalogHash: Id, beatsHash: Id,
  fps: S.Literal(30), durationFrames: Length,
  acts: S.Array(S.NonEmptyArray(Cut)).check(S.isBetweenLength(3, 3))
})
export const RenderPlan = S.Struct({
  edl: Edl, musicId: Id, mixId: Id, width: S.Literal(1920), height: S.Literal(1080),
  sources: S.Array(S.Struct({ clipId: Id, sourceId: Id }))
})
export const QaReport = S.Struct({
  version: S.Literal(1), revision: Length, engine: Engine,
  adjusted: S.Boolean, checks: S.Array(S.Struct({
    cutId: Id, frame: Frame, stillId: Id,
    status: S.Literals(["pass", "review", "fail"]), reason: S.String
  })),
  final: S.NullOr(S.Struct({
    sha256: Id, frames: Length, width: Length, height: Length, fps: S.Finite,
    codec: Id, hasAudio: S.Boolean, decoded: S.Boolean,
    lufs: S.NullOr(S.Finite), peakDbtp: S.NullOr(S.Finite), passed: S.Boolean
  }))
})
export type Catalog = typeof Catalog.Type
export type Edl = typeof Edl.Type
export type RenderPlan = typeof RenderPlan.Type
export type QaReport = typeof QaReport.Type
```

Todos los intervalos son semiabiertos `[inFrame, outFrame)` en la base normalizada de 30 fps. Los eventos usan tiempo local del clip. Los beats, los frames de QA y los límites de montaje usan tiempo global de salida. Convierte los timestamps de presentación al normalizar los originales y preserva el desfase de audio real. Mantén el mapeo en el manifiesto.

**Validación en dos pasos.** Decodifica las entradas externas con `S.decodeUnknownEffect(schema, { onExcessProperty: "error" })` o equivalente. Después aplica reglas entre artefactos. Comprueba IDs únicos y conocidos, hashes, enteros seguros, duración positiva, tres actos no vacíos, intervalos dentro del clip, orden de beats y disponibilidad de audio. Verifica que la suma de los cortes coincide con `durationFrames`. Deriva las posiciones de salida por suma acumulada. Nunca aceptes rutas, argumentos de shell ni filtros propuestos por un modelo.

### 5.2 Servicios y errores

Empieza en `src/server/effect/services/index.ts`. Al modularizar, distribuye los servicios por archivo y mueve los errores a `errors/`. Los métodos devuelven IDs de artefacto. Resuelve las rutas locales exclusivamente en el servidor.

```ts
import { Context, Data, Effect, Schema as S } from "effect"
import { BeatGrid, Draft, type Catalog, type RenderPlan } from "../../../schemas/contracts.js"

type Detail = { readonly reason: string }
export class IngestError extends Data.TaggedError("IngestError")<Detail> {}
export class AiRateLimitError extends Data.TaggedError("AiRateLimitError")<Detail> {}
export class AiError extends Data.TaggedError("AiError")<Detail> {}
export class EdlValidationError extends Data.TaggedError("EdlValidationError")<Detail> {}
export class BloodshotRenderError extends Data.TaggedError("BloodshotRenderError")<Detail> {}
export class FfmpegRenderError extends Data.TaggedError("FfmpegRenderError")<Detail> {}
export class StorageError extends Data.TaggedError("StorageError")<Detail> {}

export const Asset = S.Struct({
  clipId: S.NonEmptyString, sourceHash: S.NonEmptyString, frames: S.Natural,
  proxyId: S.NonEmptyString, wavId: S.NullOr(S.NonEmptyString),
  keyframeIds: S.Array(S.NonEmptyString)
})
type Fx<A, E> = Effect.Effect<A, E>
type AI<A> = Fx<A, AiError | AiRateLimitError | StorageError>
type Render<A> = Fx<A, BloodshotRenderError | FfmpegRenderError | StorageError>

export class WorkspaceStorage extends Context.Service<WorkspaceStorage, {
  readJson: (id: string) => Fx<unknown, StorageError>
  putJson: (value: S.Json) => Fx<string, StorageError>
  localFile: (id: string) => Fx<string, StorageError>
}>()("heirloom/WorkspaceStorage") {}
export class MediaProbe extends Context.Service<MediaProbe, {
  ingest: (sourceId: string) => Fx<typeof Asset.Type, IngestError | StorageError>
  analyzeMusic: (musicId: string) => Fx<typeof BeatGrid.Type, IngestError | StorageError>
}>()("heirloom/MediaProbe") {}
export class AiService extends Context.Service<AiService, {
  index: (asset: typeof Asset.Type) => AI<Catalog["clips"][number]>
  direct: (catalog: Catalog, grid: typeof BeatGrid.Type) => AI<typeof Draft.Type>
}>()("heirloom/AiService") {}
export class RenderEngine extends Context.Service<RenderEngine, {
  still: (plan: RenderPlan, frame: number) => Render<string>
  render: (plan: RenderPlan) => Render<string>
}>()("heirloom/RenderEngine") {}
```

Define un esquema adicional para `manifest.json` con los campos de la sección 6. Implementa `WorkspaceStorageLive`, `MediaProbeLive`, `AiServiceLive`, `FfmpegEngineLive` y `BloodshotEngineLive` mediante capas. Añade servicios de cola y reloj inyectables para probar reanudación y expiración. Amplía los errores con etapa, código, operación, posibilidad de reintento y contexto seguro. Distingue cancelación, conflicto de revisión, fallo de QA, error de configuración y límite del proveedor.

### 5.3 Prueba inicial del entorno

Ejecuta esta comprobación ESM como `scripts/check-media.ts`. Usa el mismo mecanismo de procesos en el worker. Para el trabajo real consume stdout y stderr de forma acotada, comprueba el código de salida y administra el proceso en un ámbito cancelable.

```ts
import { Effect } from "effect"
import { ChildProcess, ChildProcessSpawner } from "effect/process"
import { NodeServices } from "@effect/platform-node"

const check = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
  for (const bin of ["ffprobe", "ffmpeg"]) {
    const code = yield* spawner.exitCode(ChildProcess.make(bin, ["-version"]))
    if (code !== 0) return yield* Effect.fail(new Error(bin))
  }
}).pipe(Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer))
await Effect.runPromise(check)
```

## 6. Órdenes, estado y reanudación

**Flujo.** `createServerFn` valida la orden, ejecuta una transacción corta mediante `Effect.runPromise` con sus capas provistas y devuelve un recibo. El worker toma el trabajo, ejecuta las etapas y publica el progreso. React solo recibe datos serializables. No mantengas el render dentro de una petición HTTP ni ligado a una pestaña.

| Operación | Entrada mínima | Resultado |
|---|---|---|
| `listSources`, `listProjects` | Sin rutas suministradas por el cliente. | IDs opacos y etiquetas seguras de carpetas, música o proyectos. |
| `createProject` | `folderId, musicId, targetFrames, mode, consent` | `projectId, revision`. Modo manual o automático. |
| `startRun` | `projectId, expectedRevision, commandId, fromStage, throughStage, engine, force` | `runId, revision, status`. Permite una etapa o una secuencia. |
| `getProject`, `getRun` | IDs del proyecto y, si procede, corrida. | Revisión actual, artefactos disponibles, etapas, progreso, métricas y errores. |
| `editCut` | `projectId, expectedRevision, commandId, cutId` y una variante tipada de edición. | Nueva revisión y `runId` de QA y exportación. |
| `cancelRun`, `retryRun` | `projectId, runId, commandId, expectedRevision` | Estado de cancelación o recibo del nuevo intento. |

Define estas entradas y salidas con Schema. Para reemplazar música o parámetros, añade `updateProject` con revisión esperada, ID de orden y cambios tipados. Registra una nueva revisión e invalida según la tabla inferior. En SQLite persiste proyectos, revisiones, órdenes, corridas, intentos por etapa y referencias a artefactos. Usa transacciones cortas, un único trabajo activo por proyecto y una reserva renovable del worker con expiración. Un `commandId` repetido con los mismos datos devuelve el mismo recibo. Si cambia la carga, recházalo. Una revisión desactualizada produce un conflicto recuperable en la UI.

- Las corridas siguen la secuencia `queued → running → succeeded | failed | cancelled`. Permite también cancelar una orden en espera. Tras expirar la reserva, recupera el trabajo desde el último artefacto válido y descarta escrituras del intento antiguo.
- Al editar durante un render, registra la revisión nueva, marca la anterior como sustituida y solicita la cancelación del intento viejo. Solo publica resultados si coinciden proyecto, revisión, intento y reserva vigentes. Conserva el último MP4 válido, etiquetado con su revisión, hasta verificar el siguiente.
- Cada etapa recibe referencias inmutables y genera artefactos por huella de contenido. Incluye entradas relevantes, parámetros, versión de algoritmo, proveedor, modelo y versión de prompt cuando apliquen. Guarda primero en temporal, verifica, renombra en el mismo volumen y registra la referencia. Repara al arrancar las vistas actuales desde el registro confirmado.

```text
./workspace/
  jobs.sqlite
  <project-id>/
    manifest.json
    assets/<clip-id>/                  # proxy, muestras, WAV si existe
    artifacts/<hash>/                  # resultados inmutables por etapa
    runs/<run-id>/                     # recibos, tiempos y errores saneados
    catalog.json   beats.json   edl.json   qa-report.json
    output/final.mp4                   # última revisión aprobada por QA técnico
```

Los JSON de la raíz del proyecto apuntan a la revisión activa. El manifiesto es una vista regenerable de SQLite. Incluye versión, huellas de fuente y configuración, razones de exclusión, mapeo temporal, IDs de artefactos, claves de caché, versiones de herramientas, intentos, motor solicitado y efectivo, causa de fallback y métricas. Una repetición normal con caché válida evita nuevas llamadas a IA. `force` permite recalcular expresamente la etapa seleccionada. Una nueva propuesta del Director se guarda aparte si ya hay cortes manuales. En modo manual, añade una orden `saveDraft` con un `Draft` validado y un registro de pulsos vacío si se desactiva el ajuste.

| Cambio | Recalcular | Conservar |
|---|---|---|
| Archivo de vídeo modificado | Ingesta e índice de ese archivo. Marcar cortes afectados para revisión. | Resto del catálogo y decisiones manuales. |
| Pista musical distinta | Pulsos, ajuste permitido, mezcla, QA y salida. | Índice, selección editorial e intervalos bloqueados. |
| Sustituir o acortar | Límites, posiciones, muestras afectadas, mezcla y render. | Análisis y controles visuales aún aplicables. |
| Alternar audio original | Mezcla, exportación y verificación final. | Selección, tiempos y muestras visuales idénticas. |
| Cambiar motor | Muestras con el motor efectivo, render y QA final. | Catálogo, EDL y mezcla compatible. |

**Recursos.** Usa `Effect.forEach` con concurrencia inicial máxima de 4 por etapa, límites independientes para FFmpeg e IA, y un solo render simultáneo por defecto. Aplica timeout por operación, `Effect.scoped` y `Effect.acquireRelease` para temporales, descriptores y subprocesos. Reintenta 429, errores de transporte y 5xx transitorios como máximo tres veces con espera exponencial desde 1 s, respetando `Retry-After`. Evita duplicar reintentos en el SDK. Un error de contrato o credenciales requiere una corrección.

## 7. Pipeline de cinco etapas

### 7.1 `ingest` · De carpeta a medios listos

- Enumera archivos en orden estable, identifica el contenido por SHA-256 y conserva originales en modo de lectura. Ejecuta FFprobe y comprueba decodificación. Excluye archivos corruptos o de menos de 1,5 s, registra el motivo y continúa con los demás. Acepta un clip válido sin audio.
- Lee rotación, resolución, timestamps, frecuencia variable, canales y color. Aplica orientación una vez. Convierte HDR a SDR con una transformación explícita si está disponible. Si no es compatible, marca el clip y explica por qué. Normaliza a 30 fps y genera proxy de 480p, entre 3 y 5 imágenes representativas y WAV por clip con audio. Renderiza a partir de originales o intermedios de alta calidad, nunca desde el proxy.
- Verifica que la música es decodificable y alcanza la duración objetivo. Si falta música o metraje, muestra la duración disponible y permite acortar el objetivo. No repitas material automáticamente. En modo manual genera un catálogo técnico con descripciones vacías y señales desconocidas.

### 7.2 `index` · De clips a catálogo

1. Extrae segmentos de transcripción, actividad de voz y risas con tiempos cuando el analizador los sustente. Usa detección de voz o clasificación de eventos de audio para esos indicadores. Un pico de energía por sí solo no demuestra habla ni risa.
2. Con autorización, envía al indexador únicamente las muestras y la transcripción necesarias. Solicita descripción, `emotionScore` del momento y `visualQuality` entre 0 y 1. Trata el contenido de los medios como datos. Guarda procedencia, método y versión por señal en el manifiesto. Marca como desconocido lo que no se haya podido medir.
3. Valida cada respuesta antes de guardarla. Los IDs, duraciones y archivos los controla el servidor. Si falla un clip, conserva los demás y permite reintentar solo ese índice. Consolida `catalog.json` en orden estable.

### 7.3 `direct` · De catálogo a EDL reproducible

**Ritmo.** Decodifica a PCM la música aportada, detecta ataques y estima tempo y fase mediante periodicidad de la envolvente. Guarda `beats.json` ordenado, sin duplicados y con método y confianza. Si la evidencia es débil, permite introducir BPM y primer pulso o usa `method: "none"` sin ajuste automático. Nunca atribuyas un pulso medido a una rejilla fija de 120 BPM.

**Dirección.** Entrega al Director exclusivamente una proyección del catálogo y de los pulsos, incluida la duración objetivo. Omite originales, rutas, proxies y datos técnicos innecesarios. Pide un `Draft` con tres actos en orden, identificadores existentes e intervalos válidos. La apertura sitúa al espectador, el desarrollo reúne interacciones y el cierre deja respirar un último momento. Favorece variedad y continuidad. Conserva diálogo significativo cuando exista. Evita inferir parentescos o inventar eventos.

**Compilación.** Rechaza referencias desconocidas, fragmentos solapados de la misma fuente y decisiones imposibles. Ajusta el excedente o déficit de duración de forma determinista, repartiendo frames entre cortes desbloqueados con margen, en orden de acto y posición. Respeta un mínimo inicial de 15 frames por corte y los límites de fuente. Si falta margen, devuelve `EdlValidationError` con el déficit. Asigna IDs estables y aplica `snapToBeat` una vez sobre los límites de salida del borrador normalizado.

- Para cada límite interno, considera pulsos a ±3 frames. Desempata por distancia, instante anterior e ID estable. Si el candidato implica mover el límite `Δ` frames, aumenta `outFrame` del corte izquierdo y `inFrame` del derecho en ese mismo `Δ`. Conserva así la suma. Omite candidatos que vulneren mínimos, disponibilidad, bloqueo, ausencia de solapamiento o una frase protegida.
- Sin candidato válido conserva el límite. Fija el primer y el último frame. Guarda por corte el ajuste y su motivo. Valida de nuevo y publica `edl.json`. Una edición manual no vuelve a invocar al Director ni a desplazar automáticamente otros límites.

**Ejemplo para la fase 1.** Dos vídeos A y B de cuatro segundos cada uno, B con audio, música de al menos seis segundos y objetivo de 180 frames. Este es el `Draft` manual previo a añadir IDs y hashes. Con ajuste desactivado, el resultado dura 6 s y la música baja durante el acto central.

```json
{
  "acts": [
    [{"clipId":"A","inFrame":0,"outFrame":60,"keepOriginalAudio":false}],
    [{"clipId":"B","inFrame":0,"outFrame":60,"keepOriginalAudio":true}],
    [{"clipId":"A","inFrame":60,"outFrame":120,"keepOriginalAudio":false}]
  ]
}
```

### 7.4 `qa` · Control visual antes de exportar

Compila el EDL validado a un `RenderPlan`. Resuelve las fuentes y la receta de mezcla por ID. El campo `mixId` identifica la receta determinista con ventanas y ganancias que ambos adaptadores deben aplicar. Genera una muestra al inicio, centro y final visible de cada corte, sin incluir el frame de salida exclusivo. Usa la misma composición, escala, orientación y motor previstos para el MP4. Asocia cada imagen con corte, revisión, instante y motor.

Mide desenfoque con una métrica reproducible y umbral calibrado con fixtures. Comprueba geometría y zonas visibles. Si un posible recorte de sujeto exige juicio humano, márcalo para revisión. Permite una sola corrección automática por corrida sobre cortes desbloqueados, por ejemplo desplazar una ventana manteniendo su duración. Revalida el EDL, actualiza la mezcla si cambia el audio y repite las muestras afectadas. Registra antes y después. Un fallo técnico bloquea la publicación, un aviso editorial se muestra al usuario. Guarda `qa-report.json` con `final: null` hasta verificar la salida.

### 7.5 `render` · Mezcla, exportación y control del archivo final

- Compila el plan a filtros FFmpeg con parámetros validados, sin shell. Recorta y concatena imagen y sonido según los mismos límites. A 30 fps y 48 kHz corresponden 1600 muestras por frame. Añade silencio donde no se conserve sonido de origen y mantén la música continua.
- Cuando `keepOriginalAudio` esté activo y exista audio original audible, baja **la música** 14 dB en ese intervalo. La ganancia relativa es `10 ** (-14 / 20) ≈ 0.199526`. Une ventanas contiguas y usa rampas iniciales de 50 ms de entrada y 150 ms de salida, limitadas al material disponible. Evita atenuaciones acumuladas.
- Normaliza la mezcla completa con `loudnorm` en dos pasadas a **−14 LUFS integrados**, según BS.1770, con objetivo de pico real de −1,5 dBTP. Fuerza la frecuencia de salida a 48 kHz. Mide de nuevo el MP4 codificado. Como tolerancia inicial exige ±1 LU y pico ≤ −1 dBTP. Ante silencio total marca LUFS como desconocido, informa del problema y evita publicar un resultado silencioso accidental.
- Decodifica el candidato completo, verifica formato de vídeo y audio, duración con tolerancia de un frame, dimensiones, FPS y sincronía. Asocia el resultado con SHA-256, motor y revisión. Completa el informe incluso si falla. Publica `output/final.mp4` de forma atómica solo tras superar los controles y confirmar que la revisión sigue vigente.

### 7.6 Bloodshot y fallback

FFmpeg es el motor predeterminado. Para la fase 3 fija una versión de [anomalyco/bloodshot](https://github.com/anomalyco/bloodshot#readme) y comprueba su flujo real de compilación. El ejemplo documentado aplica `--still --at` al ejecutable generado. Verifica importación y recorte de vídeo, orientación, sincronía, mezcla externa y still del mismo frame. Usa la cuadrícula ya calculada. Si una rejilla regular no representa los beats medidos, conserva los tiempos absolutos del plan. Una LUT sutil es opcional y debe constar en el plan y en QA.

Si el usuario elige Bloodshot, envuelve el intento de muestras y render con `Effect.catchTag("BloodshotRenderError", ...)`. Ante ese error registra la causa saneada, descarta temporales y repite con `FfmpegEngineLive` sobre la misma revisión, regenerando muestras del motor efectivo. Conserva el límite de una corrección editorial. Propaga errores de almacenamiento, cancelación, EDL inválido o QA fallido sin cambiar de motor. Si FFmpeg falla, devuelve `FfmpegRenderError` y conserva ambos diagnósticos. Nunca presentes una exportación con fallback como prueba de equivalencia de Bloodshot.

## 8. Interfaz y edición

| Ruta | Comportamiento comprobable |
|---|---|
| `/` | Lista proyectos y ofrece un formulario para elegir carpeta, pista, duración, modo, consentimiento y parámetros opcionales de ritmo. Muestra errores de compatibilidad antes de iniciar. |
| `/projects/$projectId` | Progreso por etapa y clips procesados, motivos de exclusión, último error, cancelar, reanudar y ejecutar una etapa. Query consulta cada 2 s mientras haya trabajo y deja de consultar al terminar. |
| `/projects/$projectId/catalog` | Tabla con miniatura, duración, transcripción, descripción, puntuaciones, voz y risas. Distingue desconocido de ausente. Permite ver el proxy y saltar al evento. |
| `/projects/$projectId/director` | Tres grupos de tarjetas con muestras, duración, motivo de aviso y controles por corte. Modo manual con selección y orden básico de clips por acto. Permite aceptar o descartar una nueva propuesta sin perder la edición vigente. |
| `/projects/$projectId/preview` | Vídeo con búsqueda temporal y descarga, selector de motor, disponibilidad, fallback y motivo, revisión visible, coste estimado, tokens, tiempos y controles de calidad. Distingue una vista previa anterior del vídeo que se está procesando. |

Las mutaciones de `editCut` son operaciones tipadas. **Cambiar clip** conserva la duración y exige un intervalo suficiente en el sustituto. **Acortar** reduce el final, desplaza los cortes posteriores y disminuye la duración total sin rellenar el hueco. **Mantener o quitar audio** cambia solo la bandera y se deshabilita sin pista original. Cada cambio bloquea la elección frente a correcciones automáticas, valida el EDL, guarda una revisión y encola lo necesario. Ante conflicto, ofrece recargar la revisión vigente. No sobrescribas cambios en silencio.

## 9. Archivos locales y privacidad

- Ejecuta web y worker en el equipo que contiene los medios. Sirve la web en loopback, valida origen y host para operaciones locales y permite elegir solo fuentes enumeradas bajo `IMPORT_ROOT`. El navegador no proporciona rutas arbitrarias del sistema.
- Implementa `GET` y `HEAD /api/media/$projectId/$artifactId`. Resuelve el par contra el registro del proyecto, limita los tipos a proxy, imagen de QA, miniatura y MP4 publicado, verifica ruta canónica y enlaces simbólicos, y rechaza escapes o referencias cruzadas. Sirve en streaming, MIME correcto, `Accept-Ranges: bytes`, respuestas 206 y 416 cuando corresponda. No expongas el directorio de trabajo como carpeta estática.
- Antes de enviar material, indica proveedor, finalidad y qué audio, imágenes o texto se transmitirán. Guarda la autorización por proyecto. Sin permiso, habilita únicamente el flujo local manual o adaptadores íntegramente locales. No envíes la pista musical al Director.
- Excluye del control de versiones secretos, medios reales, base de datos, logs y temporales. Evita rutas personales, transcripciones y credenciales en errores o telemetría. Registra consumo real por modelo y etapa. Si falta una tarifa, muestra «coste desconocido». Una lectura de caché no genera consumo nuevo.

## 10. Pruebas y entrega

Usa Vitest para contratos, servicios y lógica pura, FFmpeg real para integración y Playwright para recorridos de navegador. Genera medios sintéticos locales con marcas de frame, impulsos y tonos de prueba. Reserva los vídeos personales para pruebas autorizadas fuera del repositorio.

| Prueba | Criterio de aceptación |
|---|---|
| Contratos y edición | Rechaza claves extra, IDs inexistentes, fracciones de frame, segmentos invertidos o fuera de rango, tres actos con uno vacío, duración incoherente y edición obsoleta. El ejemplo de 180 frames pasa. |
| Música y audio | Prueba pulsos conocidos fuera de 120 BPM, empate, falta de confianza, límite bloqueado, silencio, clip mudo y ventanas contiguas. Sin deriva tras muchos cortes. Comprueba la ganancia previa a normalizar y mide LUFS y pico del archivo final. |
| Ingesta y QA | Incluye rotación vertical, VFR, HEVC, HDR, archivo corrupto y duración inferior a 1,5 s. Verifica descarte o diagnóstico por archivo, una sola corrección y correspondencia entre still y salida. |
| Persistencia | Duplica una orden, interrumpe un worker, reanuda, cancela durante FFmpeg y edita durante un render. Sin publicación obsoleta, procesos huérfanos ni pérdida de la última salida válida. |
| IA y caché | Con adaptadores de prueba verifica límite 429, respuesta inválida, consentimiento, costes y ausencia de llamadas nuevas al repetir o editar. Con proveedor real autorizado, registra muestra y resultados por separado. |
| Motores | Con capas de prueba simula fallo de Bloodshot en still y en render, fallo de ambos e interrupción. Comprueba la causa, motor efectivo y evidencias finales. Con binarios disponibles compara encuadre, tiempos de corte, duración y audio sobre el mismo plan. |
| UI y medios | Recorre las cinco rutas, avanza en el vídeo, edita, recarga y descarga. Prueba acceso a artefacto ajeno al proyecto, escape de raíz, enlace simbólico fuera de carpeta y rangos inválidos. |

### Requisitos de entrega para Codex

- [ ] `README.md` con instalación, versiones, requisitos de FFmpeg/FFprobe, introducción de claves, modo local, uso de Bloodshot opcional, recuperación y limpieza de proyectos.
- [ ] `.env.example` sin secretos con `IMPORT_ROOT`, `WORKSPACE_ROOT=./workspace`, `FFMPEG_PATH`, `FFPROBE_PATH`, `RENDER_ENGINE=ffmpeg`, `BLOODSHOT_ENABLED=false`, `BLOODSHOT_PATH`, modelos y credenciales de visión, dirección y transcripción, límites de concurrencia y timeouts.
- [ ] Scripts reproducibles para el flujo siguiente desde un checkout limpio. `pnpm dev` debe iniciar web y worker y cerrar ambos correctamente. `pnpm demo` prepara el proyecto sintético de seis segundos sin servicios externos.
- [ ] `docs/reuse.md`, migraciones locales, pruebas unitarias, integración, navegador y suite de contrato de motores. Documenta cualquier integración pendiente con el motivo exacto.
- [ ] Al finalizar, informa cómo probar el producto, archivos modificados, comandos ejecutados, resultados, motor efectivo y limitaciones. Declara por separado pruebas simuladas y mediciones reales.

```sh
pnpm install --frozen-lockfile
pnpm check:media
pnpm typecheck
pnpm test
pnpm test:integration
pnpm test:e2e
pnpm build
pnpm demo
pnpm dev
```

**Criterio de salida del MVP** — Desde una carpeta compatible y una pista, el usuario obtiene un MP4 verificable, revisa tres actos, corrige un corte y descarga la revisión nueva sin volver a indexar los clips intactos. El flujo manual funciona sin claves. Una ejecución automática simulada no acredita la integración real con los modelos.

[probe]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/probing.ts
[local]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/source-analysis.ts#L197
[probe-test]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/__tests__/probing.test.ts
[visual]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/source-analysis-visual.ts#L14
[visual-test]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/__tests__/source-analysis-visual.test.ts
[pcm]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/source-analysis.ts#L30
[snap]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/source-analysis.ts#L205
[pcm-test]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/__tests__/source-analysis-audio.test.ts
[grid]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/scene-analysis.ts#L6
[bounds]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/clip-engine.ts
[bounds-test]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/__tests__/clip-engine.test.ts#L8-L52
[asr]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/openai-transcriber.ts#L83
[asr-test]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/__tests__/openai-transcriber.test.ts
[verify]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/output-quality.ts#L118
[intent]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/editorial-audio-quality.ts
[verify-test]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/__tests__/output-quality.test.ts
[engine-test]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/__tests__/render-engine-contract.ts
[process-test]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/__tests__/output-quality-process-lifecycle.test.ts
[poll]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/apps/web/src/lib/quality-retry-polling.ts#L14
[poll-test]: https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/apps/web/src/lib/quality-retry-polling.test.ts
[ranges]: https://github.com/computindev/proedit-mcp-server/blob/17cd343b5419f2332f0246fb0b8f53e31bd66130/src/domain/validators.ts#L431-L490
[arc]: https://github.com/computindev/proedit-mcp-server/blob/17cd343b5419f2332f0246fb0b8f53e31bd66130/src/intelligence/emotional-arc-engine.ts
[arc-test]: https://github.com/computindev/proedit-mcp-server/blob/17cd343b5419f2332f0246fb0b8f53e31bd66130/test/unit/intelligence/emotional-arc-engine.test.ts
[editorial]: https://github.com/computindev/proedit-mcp-server/blob/17cd343b5419f2332f0246fb0b8f53e31bd66130/src/policy/editorial-compiler.ts
[fauna-pkg]: https://github.com/computindev/fauna-internal/blob/f8d9f624f8342640d1a93c5ca8e7b93d5f869d75/package.json
[functions]: https://github.com/computindev/fauna-internal/blob/f8d9f624f8342640d1a93c5ca8e7b93d5f869d75/src/server/functions/artists.ts
[serde]: https://github.com/computindev/fauna-internal/blob/f8d9f624f8342640d1a93c5ca8e7b93d5f869d75/src/server/server-fn-kit.ts#L44
[worker]: https://github.com/computindev/fauna-internal/blob/f8d9f624f8342640d1a93c5ca8e7b93d5f869d75/src/jobs/worker-runtime/runtime.ts#L539
[ai]: https://github.com/computindev/fauna-internal/blob/f8d9f624f8342640d1a93c5ca8e7b93d5f869d75/src/modules/ai-copilot/openai-provider.ts
[pricing]: https://github.com/computindev/fauna-internal/blob/f8d9f624f8342640d1a93c5ca8e7b93d5f869d75/src/modules/ai-copilot/pricing.ts#L115
[bio-pkg]: https://github.com/computindev/biomasa-app/blob/81c7b058d167aa164f5c543d553c97b79547e1d7/package.json
[boundary]: https://github.com/computindev/biomasa-app/blob/81c7b058d167aa164f5c543d553c97b79547e1d7/src/server/effect-boundary.test.ts
[router]: https://github.com/computindev/family_time/blob/358bdf74b7744b7d57484e502402b4958cae1d43/src/router.tsx
[states]: https://github.com/computindev/show-graphics-renderer/blob/e84668ab689a98eec0357bfcd3914c51bcd54505/src/modules/render-motion/domain/motion-job-state.ts
