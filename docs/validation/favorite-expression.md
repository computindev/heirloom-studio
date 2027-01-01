# A different glance, the same question

**H76 · Jobs 02 and 03 · 1 January 2027.** Two pictures of a toy differed in the direction of its gaze. Their source hashes differed, but all 108 signature bytes matched. Discovery chose the first image for the opening. The rehearsal called for the second. The original command rejected a photo choice as an unknown field.

## Reproduce

Run `pnpm typecheck`, `pnpm exec vitest run tests/agent-tools.test.ts tests/discovery.test.ts tests/jobs.test.ts --maxWorkers=1` and `pnpm exec playwright test tests/favorite-expression.spec.ts --workers=1`. The browser scenario uses local FFmpeg with the flite filter, a generated test tone, three synthetic gazes, three teal cards and a three-second synthesized recording. It skips on builds without flite.

1. Upload the seven items in the browser test, choose eight seconds and keep voice detection enabled in manual mode. Enable story discovery and choose **Una voz para empezar**.
2. Open **Comparar fotos parecidas**, then **Comparar en grande**. Switch photos with the radio controls or arrow keys. The full indexed poster stays in the same frame. The caption identifies the suggestion and the photo currently in the shot. Press Escape to return to the opener with the draft as it was.
3. Open the large view again, choose **Foto 2** and press **Usar en esta toma**. Check the unsaved-choice notice, then undo. Try **Foto 6** on the first teal shot. It becomes unavailable in both views of the other teal shot. Undo that change as well.
4. Choose **Foto 2**, then refresh. The draft choice and notice disappear. Choose it again, visit **Tal como llegó** and return. Each story keeps its own preview while the picker is open. The notice names every story with pending choices.
5. Use **Ir a la voz** to check the second shot. Only **Crear esta película** submits the selected story and its replacements. Reload and check the first shot in **Montaje**.

The [agent command](../agentes-cli.md#probar-una-historia-antes-de-exportar) accepts explicit owner choices with write permission. Read-only and proposal-only clients could not select a story. The CLI trial preserved a separate protected recording with a cutaway, muted score and 6 dB reduction. Replaying the command returned its first receipt. A stale run, repeated selection, mismatched photo, short source, video, previously used cutaway and exact duplicate all failed before any write.

## Large-photo rehearsal

Chromium displayed the indexed posters at 284 CSS pixels wide on a 320 × 720 viewport and 852 pixels wide on a 1280 × 990 viewport. The two gazes occupied the same rectangle when switching at phone width. The browser scenario saves phone, desktop and unsaved-choice screenshots in its Playwright output. The third gaze was keyboard-accessible. Escape restored focus and left the cut intact. After an explicit choice, the shared teal alternative was disabled in both controls for the other shot. Refresh cleared the provisional selection, while switching stories within the picker retained it. Approval rendered the rightward gaze in the opening and retained the original second-shot audio decisions. The new export also matched the indexed WAV with a zero-offset Pearson correlation of 0.99992 over the 129,600 samples of that shot at 48 kHz mono.

The comparison uses the existing indexed JPEG, up to 960 pixels on its long edge in this rehearsal. It shows the complete movie framing, including any padding created at import. Full-resolution inspection and emotional preference require separate evaluation.

## Original five-item rehearsal

Chromium at 320 CSS pixels showed both gazes without horizontal overflow. Before approval the project still had no edit. The chosen edit changed exactly one source ID. The opening kept its 45 frames. The synthesized question occupied movie frames [45, 126) using source frames [4, 85) at 30 fps. The microphone stayed on and the score stayed off during that shot.

- The FFmpeg 7.1.5 export passed final verification with 240 frames at 1920 × 1080. Decoding both eyes confirmed the rightward gaze. The automatic blur check flagged the solid cards for review.
- Decoding the indexed WAV and exported AAC to mono at 48 kHz and comparing the above intervals gave a zero-offset Pearson correlation of 0.99992 across 129,600 samples. This checks timing and content. It does not measure speech intelligibility.
- After stopping the test worker, run `pnpm archive export ID COPY` against the same isolated roots, then `pnpm archive verify COPY` and `pnpm archive restore COPY NEW_ROOT`. The compact copy recovered one revision, 30 files, all four shot decisions and the approved film with matching SHA-256 `e66d502415a279444264866d66a27daaf26868dbdb14f1bc9ae884bb439b3dd4`. Recovery rebuilt the catalog hash. Compare the acts and source hashes separately.

Both rehearsals use synthetic material. The local signature measures coarse visual similarity. It can group unrelated photos and miss genuine neighbors. It cannot judge which expression a family prefers. Only unused silent photographs with enough frames qualify, and the comparison leaves existing cutaways in place.
