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
