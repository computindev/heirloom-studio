# Music between recordings

In Montaje, open **Ajuste fino y sonido de la toma**, turn on **Suavizar la música entre las tomas**, then use **Escuchar el paso al ambiente**. The first audition favors a short gap with recordings on both sides. For a longer approach, it starts two seconds before the recording, including across a photo cut when necessary. Compare holds the same movie frame across versions. Director and the local MCP director accept “Suaviza la música entre las tomas” and “Recupera la música habitual entre las tomas”. Each creates a reviewable finish proposal. The switch remains available to turn off after edits remove its eligible photos.

## Listening decision

The editor selected C for the photographed gap from 91.7 to 95.7 s in Yellowstone E and B for the approach into the field recording at 167.5 s. C lifts the piano as much as 4.68 dB above an 18 dB duck, giving the footsteps and birds room on either side. B gives the low note 1.25 s to settle before the birds enter. The restored edit has actual scored, microphone-off photographs at both locations. Its three surrounding source intervals peak at −24.5, −36.4 and −37.8 dBFS. All three pass the ordinary-ambience check with E’s settings. The same rule also finds isolated approaches into 84.233 s and 134.1 s. These are source checks. The editor owns listening and verification of the full restored export.

## Gain and eligibility

Consecutive scored photographs with their microphone off count as one run across act boundaries. A following microphone must be enabled, have a local stereo peak above −50 dBFS, have a completed voice scan and have no overlapping voice, reserved speech, transcript or laughter. An explicit music pause interrupts the run. If the current ambience treatment softens the recording’s duck attack or release, that edge cannot anchor a bridge. A silent recording cannot anchor one either. A photo overlay on a moving shot leaves the underlying recording in control.

Before an eligible microphone, the score approaches the selected duck depth in dB using a half cosine over the last 1.25 s, shortened to fit the photo run. With eligible microphones on both sides and a gap up to four seconds, it can recover up to 26% of the selected depth. Both sides ease over 1.75 s and very short gaps recover less. The extra two-sided ceiling fades smoothly from full weight at four seconds to zero at six. Only the approach remains on longer runs. The bed takes the lowest of this cap, ordinary ducking, quiet ending and quiet return, followed by its existing pause and edge fades. Original samples, their gain and source timing follow the prior mix.

Render checks actual WAV intervals in its existing metering pass. Preview uses the same measurements, including the existing loud-ambience test when enabled. A missing measurement is labeled. The monitor applies only the parts supported by verified source intervals. It applies the cap at the movie frame. The monitor still approximates the renderer’s short ordinary duck attack, release and final mastering. The renderer applies score gain to 5 ms stereo blocks and uses the existing reference master and decoded AAC delivery checks. A mix dominated by capped entrances may need the existing ordinary mastering fallback to meet delivery levels. A per-shot microphone reduction retains its stricter reference contract.

A missing or disabled flag keeps prior render keys. With the switch on and a structurally eligible run, only the mix key includes the option and catalog hash. WAV levels become known after cache lookup, so an all-silent or already-softened candidate can get a new receipt for the same audio. No eligible run or zero duck depth keeps the ordinary key. Undo, version restore and accepting a proposal preserve the flag through the existing finish schema.

## Regression evidence

The new contract initially failed at the missing helper, schema and Director action. The CPU fixture produced a 0 dB center-of-gap change where −13.32 dB was required. A separate red test caught a rebound when a treated loud field recording followed the photo. With the fix, the entire PCM and decoded AAC for that fixture are byte-identical with the option on and off.

The 40 s fixture uses the bundled Ternura piano, synthetic stereo microphones, a digitally silent microphone and a 64 × 48 moving-picture container. All six encoded films pass the existing decoded H.264/AAC, peak, loudness, start, duration and frame checks. The ordinary master measured −14.21 LUFS and −2.02 dBTP, the bridge −14.54 LUFS and −2.06 dBTP. The already-softened versions both measured −14.39 LUFS and −2.07 dBTP. The final pair adds a 6 dB microphone trim, an explicit pause, quiet return and quiet ending. The trimmed microphone PCM remains identical across that pair, the music pause stays digitally silent, and no frame of the returning photo exceeds its existing level. RMS deltas below are relative to the ordinary version of the same film. Frame ranges are half open at 30 fps.

| Movie frames                                                                    |                 PCM |     Decoded AAC |
| ------------------------------------------------------------------------------- | ------------------: | --------------: |
| 654–666, middle of four-second gap                                              |          −13.320 dB |      −13.329 dB |
| 925–928, isolated approach near the next microphone                             |          −17.565 dB |      −17.518 dB |
| Six unaffected passages including three recordings and the digital-silence case | identical PCM bytes | within 0.009 dB |

The Chromium contract exercises audition, both source intervals, undo, save, same-frame comparison and an ineligible measured entrance. The MCP contract stages a proposal without replacing the saved mix. Version and cache contracts cover restoring the prior finish, reusing picture bytes and recovering an approved default mix after switching off.

Commands run locally, offline, with one test worker. The browser run used a dedicated local Vite port, isolated fixtures and installed Chromium.

```sh
pnpm exec vitest run tests/{unit,versions,credits,agent-intent,agent-tools,agent-byok,integration}.test.ts --maxWorkers=1 -t 'music bridge|musicBridge|music between shots|turning off quiet return'
pnpm exec vitest run tests/integration.test.ts --maxWorkers=1 -t 'music bridge|quiet return'
pnpm exec playwright test tests/music-bridge.spec.ts tests/quiet-return.spec.ts --workers=1
pnpm typecheck
```

## Listening test in a recovered album

A family wants to keep the space after laughter. The [fourth cut](quiet-return.md) did that, then the piano became the loudest thing in a four-second photo at 01:31.700. Just before the last take another bass attack pulled attention away from the scene. Preserve the original recordings, pauses, pictures, titles and timing. Let the editor choose how the music enters the scene.

1. Restore the edition with two quiet returns. Choose **Hablar con el director**. Ask “Suaviza la música entre las tomas”. The local interpreter also accepts “Smooth the music between shots”.
2. Compare the saved and proposed mixes. In a film with a short scored photo between two suitable ambient recordings, start on that photo. With longer runs, start up to two seconds ahead of the approaching recording. Check the same point on both sides. Undo, then ask again.
3. Inspect the review. Look for **Música suave entre las tomas** and the listening cue **Música entre las tomas**. Approval is separate. Export, download, close Studio and play the whole MP4 with the network disabled. Listen to the original conversations, the transition to birds and the last bass notes. Return to the saved version to check that it still uses the original mix.

The full album run exercised the comparison, approval and download before the new review summary was integrated. A regression first reproduced the summary missing a direct route to the photo. Unit checks cover its location, the setting in both directions and the older mix. Browser fixtures exercise the transport, undo and whole-film review separately. Run `pnpm test`, `pnpm test:integration` and `pnpm exec playwright test tests/music-bridge.spec.ts tests/quiet-return.spec.ts tests/proposal-review.spec.ts`.

## What we heard

US National Park Service material, Yellowstone, from multiple years. No relationship between visitors is assumed. On a restoration of the four approved films, the Director cued frame 2751. Playing the saved and proposed takes around frame 2811 gave music monitor gains of 0.80 and 0.173. The monitor is a guide. Decoded stereo in the approved MP4 determines the measurements below.

| Listening window in 30 fps frames, end excluded | Change in RMS |
| --- | ---: |
| First approach [2514, 2522) | −14.60 dB |
| Middle of the photo [2805, 2817) | −12.90 dB |
| Approach to birds [2857, 2866) | −17.21 dB |
| Approach to the herd [4010, 4018) | −14.77 dB |
| Bass before the last recording [5012, 5020) | −14.52 dB |
| End [5243, 5385) | +0.43 dB |

Decode both AAC streams to stereo PCM at 48 kHz. Slice 1,600 samples per channel per movie frame. Compare the new RMS divided by the previous RMS in dB. Across the seven complete recording windows, correlation exceeded 0.9997 and the level change was +0.42 to +0.44 dB after mastering. Source timing matched at zero lag. The H.264 stream in both files had SHA-256 `076c90ca4df6a9cafd3e05958f1b67df3cdb525d86af012fc8d6f1cfe37704d3`. Opening, closing, scene and join contact sheets also matched byte for byte.

The restored FFmpeg 7.1.5 project reused the picture. The fifth mix measured −14.80 LUFS and −1.41 dBTP. Independent Chrome playback reached 180 s in 180.134 s, unmuted and offline. It reported 108 drops among 5,396 display frames on this host. All 5,400 encoded frames decoded. Download SHA-256 `1349f12a9cc2309796dbed9ec1d6c303e8ded0ccbf771f2f070ea394bf4d4ea2`.

The photo now feels like part of the walk. The last entrance is easier to hear without the bass competing. This is an editorial assessment by an agent. A family has yet to compare the mixes on its own speakers.
