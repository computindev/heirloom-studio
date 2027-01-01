# A different glance, the same question

**H76 · Jobs 02 and 03 · 1 January 2027.** Two pictures of a toy differed in the direction of its gaze. Their source hashes differed, but all 108 signature bytes matched. Discovery chose the first image for the opening. The rehearsal called for the second. The original command rejected a photo choice as an unknown field.

## Reproduce

Run `pnpm typecheck`, `pnpm exec vitest run tests/agent-tools.test.ts tests/discovery.test.ts tests/jobs.test.ts --maxWorkers=1` and `pnpm exec playwright test tests/favorite-expression.spec.ts --workers=1`. The browser scenario uses local FFmpeg with the flite filter, a generated test tone, four synthetic images and a three-second synthesized recording. It skips on builds without flite.

1. Upload the five items in the test, choose eight seconds and keep voice detection enabled in manual mode. Enable story discovery and choose **Una voz para empezar**.
2. Open **Comparar fotos parecidas**. Select **Foto 2**, undo, select it again, visit **Tal como llegó** and return. Each story retains its own preview in the current picker. Leaving or refreshing before approval drops the unsaved choices.
3. Use **Ir a la voz** to check the second shot. Only **Crear esta película** submits the selected story and its replacements. Reload and check the first shot in **Montaje**.

The [agent command](../agentes-cli.md#probar-una-historia-antes-de-exportar) accepts explicit owner choices with write permission. Read-only and proposal-only clients could not select a story. The CLI trial preserved a separate protected recording with a cutaway, muted score and 6 dB reduction. Replaying the command returned its first receipt. A stale run, repeated selection, mismatched photo, short source, video, previously used cutaway and exact duplicate all failed before any write.

## Local evidence

Chromium at 320 CSS pixels showed both gazes without horizontal overflow. Before approval the project still had no edit. The chosen edit changed exactly one source ID. The opening kept its 45 frames. The synthesized question occupied movie frames [45, 126) using source frames [4, 85) at 30 fps. The microphone stayed on and the score stayed off during that shot.

- The FFmpeg 7.1.5 export passed final verification with 240 frames at 1920 × 1080. Decoding both eyes confirmed the rightward gaze. The automatic blur check flagged the solid cards for review.
- Decoding the indexed WAV and exported AAC to mono at 48 kHz and comparing the above intervals gave a zero-offset Pearson correlation of 0.99992 across 129,600 samples. This checks timing and content. It does not measure speech intelligibility.
- After stopping the test worker, run `pnpm archive export ID COPY` against the same isolated roots, then `pnpm archive verify COPY` and `pnpm archive restore COPY NEW_ROOT`. The compact copy recovered one revision, 30 files, all four shot decisions and the approved film with matching SHA-256 `e66d502415a279444264866d66a27daaf26868dbdb14f1bc9ae884bb439b3dd4`. Recovery rebuilt the catalog hash. Compare the acts and source hashes separately.

This exercise used synthetic material. The local signature measures coarse visual similarity. It can group unrelated photos and miss genuine neighbors. It cannot judge which expression a family prefers. Only unused silent photographs with enough frames qualify, and the comparison leaves existing cutaways in place.
