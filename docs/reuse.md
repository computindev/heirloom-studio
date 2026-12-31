# Procedencia

Los enlaces de [la especificación](spec.md#3-mapa-de-reutilización-por-repositorio) fijan los SHA completos. No hay dependencias en tiempo de ejecución de los repos de origen. Los cambios se limitan a este repositorio.

| Origen y revisión | Adaptación | Cobertura |
|---|---|---|
| artist-reel-engine 243500d · FfprobeProber | src/server/media/process.ts usa streams, formato y flags mediante el spawner de Effect y descarta carátulas | integración con clips mudos y con pista |
| artist-reel-engine 243500d · validateClipBounds y proedit-mcp-server 17cd343 · validateRangeWithinDuration | src/server/editorial/bounds.ts integra límites semiabiertos en frames, control de referencias y solapamientos | casos de tests/unit.test.ts |
| artist-reel-engine 243500d · evaluateOutputQuality y quality-retry-polling | src/server/render/ffmpeg.ts y src/studio.tsx toman como referencia la verificación y el sondeo hasta estado terminal. Se miden los bytes finales y se usa Query | integración y navegador |
| family_time 358bdf7 · getRouter | src/router.tsx adapta la integración SSR con un QueryClient por instancia | navegador |
| fauna-internal f8d9f62 · server-fn-kit y artists | src/server/functions adapta el patrón de recibos serializables y validación de solicitudes al entorno local | navegador |
| biomasa-app 81c7b05 · effect-boundary.test | tests/unit.test.ts adapta el control de imports en TSX | Vitest |
| show-graphics-renderer e84668a · transitionMotionRenderState | src/server/jobs/db.ts adapta la tabla de transiciones a la cola de SQLite | integración |

## Imágenes de demostración

Los JPEG de public/demo son fotografías de Unsplash usadas bajo [su licencia](https://unsplash.com/license). Se obtuvieron de las siguientes URL. El comando de demostración las convierte en pequeños vídeos de prueba locales. Los tonos y el ruido de prueba son señales sintéticas, no una banda sonora.
- https://images.unsplash.com/photo-1470071459604-3b5ec3a7fe05?w=1800&q=85
- https://images.unsplash.com/photo-1470770841072-f978cf4d019e?w=1800&q=85
- https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?w=1800&q=85
- https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?w=1800&q=85
- https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?w=1800&q=85
- https://images.unsplash.com/photo-1502680390469-be75c86b636f?w=1800&q=85
- https://images.unsplash.com/photo-1516483638261-f4dbaf036963?w=1800&q=85
- https://images.unsplash.com/photo-1518837695005-2083093ee35b?w=1800&q=85

| Referencia del análisis automático | Destino y alcance |
|---|---|
| artist-reel-engine 243500d · PcmEnergyAccumulator, suggestAudioCut | src/server/media/rhythm.ts y src/server/editorial/direct.ts portan la suma de cuadrados por canal, la subida de energía y el desempate por distancia e instante. Se usan ventanas de 10 ms y una tolerancia de tres frames. Se añadieron tests a 100 BPM y en silencio. |
| proedit-mcp-server 17cd343 · compileEditorialFramework y computeArcAlignment | Se adaptó el esquema narrativo al prompt familiar, sin usar los objetivos de marketing. |
| fauna-internal f8d9f62 · openai-provider y pricing | src/server/effect/services/ai.ts adapta el patrón de control de consumo y precios a Gemini, detrás de la capa AiService. |

El adaptador de Bloodshot usa la CLI 0.1.1 y [la referencia de proyectos de vídeo](https://github.com/anomalyco/bloodshot/blob/c3530b73bd98bf59b1ab304aa0fc8658951fb281/skills/bloodshot/references/footage.md). El ejecutable y sus bibliotecas no se redistribuyen con la app.

## Fase 2 · ampliaciones verificables

Consulté en modo lectura las revisiones fijadas en [el mapa original](spec.md#3-mapa-de-reutilización-por-repositorio). Se mantienen las adaptaciones de Router de family_time, la prueba de frontera React de biomasa-app, los límites editoriales de proedit-mcp-server y las transiciones de show-graphics-renderer. Las piezas nuevas se ejecutan en el worker local y no requieren instalar los repos de origen.

| Origen | Adaptación en Heirloom | Prueba |
|---|---|---|
| [sampleVisualEvidence y visualWindow](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/source-analysis-visual.ts) y [sus pruebas](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/__tests__/source-analysis-visual.test.ts) | `src/server/media/visual.ts` y `ingest.ts` conservan las muestras RGB24 de 32 × 18 a 4 Hz y el umbral de cambio 0,22. Se leen desde un temporal de Effect. A tres instantes distribuidos se añaden hasta dos cambios separados, con tiempos en frames a 30 fps. | `tests/unit.test.ts` cubre imagen estática, cambios blanco/negro y muestra truncada. `tests/automatic.test.ts` comprueba el manifiesto y el proxy con audio. |
| [OpenAiCompatibleTranscriber](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/openai-transcriber.ts) y [casos de contrato](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/__tests__/openai-transcriber.test.ts) | `src/server/effect/services/ai.ts` aplica la separación de errores transitorios y de formato, la validación de segmentos y la identidad de proveedor controlada por servidor a las respuestas de Gemini. `pipeline/index-clips.ts` aísla el fallo por clip. | `tests/provider.test.ts` y `tests/index-retry.test.ts` comprueban consentimiento, 429, intervalos fuera de rango, reintento selectivo y ausencia de nuevas solicitudes al actualizar. |
| [suggestAudioCut](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/source-analysis.ts#L205) | `src/server/editorial/direct.ts` registra el motivo de cada decisión y comprueba el intervalo barrido por el desplazamiento frente a voz y transcripción. | `tests/unit.test.ts` cubre empate, bloqueo, frases sin indicador de voz y beats repetidos. |
| [computeCostEstimateCents](https://github.com/computindev/fauna-internal/blob/f8d9f624f8342640d1a93c5ca8e7b93d5f869d75/src/modules/ai-copilot/pricing.ts#L115) | `src/server/effect/services/config.ts` calcula la estimación en USD sin redondeo por llamada. Si falta la tarifa o es inválida, devuelve null. Cada respuesta contabilizada conserva etapa y modelo. | `tests/index-retry.test.ts` verifica precios con tokens simulados y `tests/unit.test.ts` verifica el coste desconocido. |

## Fase 3 · motores y recuperación

| Origen y revisión | Adaptación | Comprobación |
|---|---|---|
| [artist-reel-engine · runRenderEngineContract y assertValidResult](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/__tests__/render-engine-contract.ts) | `tests/bloodshot.test.ts` aplica el mismo contrato a los dos adaptadores sobre el plan de Heirloom. Se conservan el estado terminal, la cabecera ftyp, el tamaño, la identificación de motor y versión y la repetibilidad. | La prueba exige que se use el motor seleccionado y compara 180 frames, las muestras y la mezcla decodificada. |
| [artist-reel-engine · ciclo de vida de procesos](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/__tests__/output-quality-process-lifecycle.test.ts) | `src/server/media/process.ts` comprueba cancelación antes de arrancar. `src/server/render/bloodshot.ts` usa una carpeta temporal por intento dentro del alcance de Effect. | `tests/engines.test.ts` verifica la limpieza antes del segundo motor y la interrupción sin cambio de motor. `tests/integration.test.ts` interrumpe FFmpeg en ejecución. |
| [artist-reel-engine · evaluateOutputQuality](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/output-quality.ts#L118) y [pruebas](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/__tests__/output-quality.test.ts) | `src/server/effect/pipeline/run.ts` vincula resultado técnico y motor con los bytes verificados en `output.receipt`. | Una pasada posterior de QA no sustituye los datos del MP4 publicado. |

## Fases 4–6 · Zapallar

| Referencia consultada | Aplicación en este repo |
|---|---|
| [Reels · FfprobeProber](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/probing.ts) | `media/process.ts` conserva el índice absoluto de la pista y `media/ingest.ts` usa ese mismo índice para el WAV y la compensación temporal. Se prioriza AAC sobre una pista secundaria APAC. |
| [Reels · sampleVisualEvidence](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/video-processing/src/source-analysis-visual.ts) | `media/visual.ts` adapta diferencias de canales a cuatro muestras por segundo para obtener una ventana local y una firma de tres imágenes. |
| [ProEdit · computeArcAlignment](https://github.com/computindev/proedit-mcp-server/blob/17cd343b5419f2332f0246fb0b8f53e31bd66130/src/intelligence/emotional-arc-engine.ts) | `editorial/story.ts` puntúa la adecuación de una toma a la intensidad de cada acto con perfiles familiares. El movimiento sirve de señal local si falta valoración editorial. |
| [Reels · validateMomentRange](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/apps/web/src/lib/moment-range.ts) | `suggestScene` propone un intervalo en la fuente actual, conserva duración y usa la validación de catálogo y revisión de Heirloom antes de sustituir el montaje. |
| [Reels · limpieza de cargas](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/apps/api/src/upload-cleanup.ts) | `functions/import.server.ts` prepara copias temporales por lote y descarta cargas interrumpidas. El transporte es local y no requiere almacenamiento remoto. |

## Director local y previsualización

El [planificador de variantes de Reels](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/variant-plan.ts) y su [derivación desde un original](https://github.com/computindev/artist-reel-engine/blob/243500d61c38bf899670247156a9651a4d0b9548/packages/domain/src/variants.ts) separan la elección reproducible de tomas de la exportación. En `src/arrange.ts` se usa el catálogo inmutable, se reservan fotogramas para el final y se eliminan propuestas idénticas. Las firmas RGB de Reels se comparan con tolerancia. Los perfiles reutilizan la estructura de tres actos de ProEdit. `src/workbench.tsx` reproduce los proxies ya existentes. Guardar vuelve a validar los tramos en el servidor.

## Edición y música originales

- [Walzer](https://github.com/DominikScholz/walzer) · paquete `walzerjs@0.2.0` (MIT). `src/music/performance.ts` usa `song`, `note` y `compileProgram` con el piano local de `src/music/piano.ts` para interpretar partituras originales. La prueba de otra duración en el navegador (`src/music/audition.worker.ts`) y el generador de WAV estéreo de 48 kHz (`src/server/media/score.ts`) comparten la misma interpretación sin depender de la red. La mezcla final se hace al exportar. Los avisos de terceros del paquete se incluyen con las dependencias.
- `src/pacing.ts` reparte fotogramas con límites de capacidad antes del ajuste musical. Lo comparten el primer montaje de álbumes y las propuestas del director. La selección cronológica cubre todo el álbum. Las propuestas de movimiento o cercanía siguen utilizando las evidencias y la estructura de tres actos de Studio.
- `src/server/render/finish.ts` aplica la misma transición a Bloodshot y FFmpeg. Los fotogramas de los bordes se prolongan solo durante el encadenado. Se mantienen los cortes de audio originales y el número total de fotogramas.
