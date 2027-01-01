# A parent compares the wind in one recording

A parent chose **Escuchar el ambiente** when making the first film. In **Hablar con el director**, “Reduce el viento” prepares the filter for the continuous microphone passage. “Deja el sonido original sin filtro” restores the untreated sound. The English equivalents are “Reduce the wind noise” and “Leave the original sound unfiltered”. The suggested phrase fills the composer and the parent decides when to send it.

## What the family hears

**Comparar cortes y sonido** opens on the proposed version. **Versión guardada** switches to the same film frame. Both sides use the checked editing picture, the original microphone and the existing delivery mixer. A parent can listen for the effect on any low sound the recording contains. **Pasar a revisión** stages the choice. **Descartar** keeps the saved export. **Aceptar y exportar** publishes the next version and keeps the preceding one in history.

The full passage must still be the eligible short recording chosen for this film. The Director checks the saved source and the current candidate, including catalog evidence and the exact shot windows, music and microphone settings. A shot-specific request, a negation or a message combining the filter with another instruction asks for clarification. A literal title may contain the word “wind”. Film-wide archival silence, a different story, detected speech, a protected cut or a cancelled run cannot produce this proposal.

The CLI and MCP `director` operations also prepare the ordinary local proposal. Staging uses its revision and catalog hash. The parent can review it in Studio. The same operation is available through the existing consented TanStack AI planner. Its response must agree with the whole verified request. Audio, transcripts and recording fingerprints stay on this device.

## Chromium trial

The browser regression imports a generated 7.2-second portrait clip with seeded microphone noise. It selects a six-second film, portrait output, local processing and **Escuchar el ambiente**. At 390 CSS pixels wide it exercises the two Spanish requests, saved and proposed playback, discard, export and restoration of the original sound.

For the missing-source check the test temporarily moved its own editing WAV. The comparison showed a retry message and had no playable media URL. After the file returned, playback crossed the first technical cut. Switching versions preserved the paused frame, project, recording, clip and the source window [0, 180). Both 1080 × 1920 exports passed their delivery checks.

| AAC packet payloads, FFmpeg 7.1.5                   | SHA-256                                                            |
| --------------------------------------------------- | ------------------------------------------------------------------ |
| Untreated preview, first export and restored export | `a8c15c008e0a9d835e34a7e3cf19b1e478dbfd3cc96837bbaf9fd28b7a17d31c` |
| Filtered preview and accepted export                | `71ca24121da1e1e3fc378b2af2a9e9e279222d0c2a26a22765be82171a888922` |

The first run exposed a side effect in proposal compilation. Accepting just the filter locked the three previously unlocked technical cuts. A filter change now carries forward their original locks when every shot window and mix setting matches.

## Reversing a chat suggestion

“Baja el viento” and “Menos viento” also prepare the filter. “Quita el filtro de viento” restores the untreated microphone. If two requests return the draft to the saved edit, the Director says “La prueba coincide con la versión guardada” and closes the comparison. The parent can undo that last request to compare the filtered draft again. A question about duration leaves that choice in place.

A regression first reproduced an empty proposal that locked all three saved cuts when accepted. The chat now compares the entire draft with the saved edit. A separate title change survives a wind reversal and can be reviewed with the original locks. The command endpoint checks again when staging the field recording. A redundant CLI or MCP proposal returns `no_change` and `leave_as_is` before creating a pending edit.

## Listening again after recovery

The [licensed phone recording and credit](phone-recording.md) supplied a second trial. At 390 × 844, play past the whistle, pause, switch to **Versión guardada**, verify the same frame, return to **Propuesta** and review. Discard the proposal first. The project still has exactly its earlier version. Ask again, accept the untreated sound and then ask for **Reduce el viento**. Each accepted revision retains the preceding output in history, the identical three shot windows and their original locks. The browser made no requests outside Studio.

The original Bloodshot 0.1.1 project with its FFmpeg backend went from edition 3 to 5. The fourth and fifth MP4s matched [the two manual editions](wind.md) byte for byte. An independent restoration used Studio’s normal FFmpeg recovery default. Editions 6 and 7 matched restored editions 4 and 5 respectively. Both engines produced the following AAC payloads in comparison and in the delivered film. Each pair held its own picture packets constant. The video encodings differ across engines.

| Source sound | AAC packet SHA-256 | LUFS | Peak, dBTP |
| --- | --- | ---: | ---: |
| Microphone | `ae4d0980c5744e2ec8b2c06fe097bea98ef0d1b58c92069b15b4eadfaf608118` | −14.73 | −1.50 |
| Less wind | `1feb0b0f95811d9a6412cdab335a9ccd6e3b0db1976dfb3137350fcbcb0f1a39` | −14.77 | −1.61 |

I heard the initial gust, a repeated quick call, then the whistle on both sides. Less wind made the latter easier to follow. I would keep it on this film. All exports had 330 portrait pictures, 1080 × 1920 at 30 fps, and stereo 48 kHz AAC. The restored films decoded with no unexpected black, frozen or silent intervals. The three technical cuts stay continuous. Use `ffmpeg -v error -i film.mp4 -map 0:a -c copy -f hash -hash sha256 -` on the bounded audition and the accepted file to repeat the audio check. The source WebM kept the published digest.

## Repeat

```sh
pnpm exec vitest run tests/agent-intent.test.ts tests/agent-tools.test.ts tests/agent-byok.test.ts --maxWorkers=1
pnpm exec playwright test tests/direct-wind.spec.ts --workers=1
pnpm typecheck
```

The provider tests use simulated HTTP responses for Gemini and OpenAI. Synthetic audio tests check the delivered sound and the behavior of the controls. A family's judgment of the microphone on its own speakers remains a listening decision.
