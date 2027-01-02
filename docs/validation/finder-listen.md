# Hearing one search result

A timed result in Finder or Clips plays the selected source interval. The owner server returns a short local recording that contains only those pictures and microphone samples. Its clock starts at zero. The label below the player keeps the times in the original clip, including fractions of a second.

In Clips, **Repetir** plays the same result. **Seguir con el clip** opens the full playback proxy at the current source position. After the excerpt has finished, this is the first frame following the result. For a result that reaches the end of the source, **Ver clip completo** starts at the beginning. The full player retains native seeking and playback controls. Switching preserves mute, volume, playback rate and the caption choice. Inline Finder keeps the result list in place and offers excerpt replay.

## Acceptance contracts

- Blocking the browser's main thread cannot let a timed result play adjacent speech. Native seeking, replay and playback rate changes have only the selected media available.
- A protected result opens in Clips with its first picture and a decision to **Reproducir con audio**. The waiting picture contains exactly one frame and has no audio stream. An isolated gesture uses the displayed context window. Continuing beyond an excerpt into a clip containing reserved audio asks for a separate decision.
- Clips can show complete, saved transcript lines on its native caption track. Cue times are relative to the loaded recording. Lines crossing a boundary, reserved or delicate exchanges, fixture text and clips without audio are omitted. Finder's inline preview offers no transcript track.
- Missing media, a stale result, or an unexpected media response leaves the excerpt unavailable. The owner can retry or search again. Switching hits cancels the old request and releases its temporary media. A hidden tab pauses playback.
- The request identifies the project, proxy, clip, source frames and consent choice. A fingerprint ties it to the catalog clip at selection time. The server checks it before and after encoding. The browser also checks the response type and selection fingerprint before assigning a media URL. Opening the full recording from a result rechecks the catalog and consent on the owner server.
- The passage encoder and its capacity limit are shared with proposal review. It uses a normalized recording WAV when available and otherwise the selected proxy audio. A photo or a clip catalogued without audio returns pictures only. Preparation streams to memory and writes no media or project edits.

## Synthetic playback experiment

On the original player at `028acc9`, a local Finder result covered frames 4 through 31 of a 120-frame recording at 30 fps. A synthetic microphone track at 48 kHz carried a 2,600 Hz marker before the result, 900 Hz inside it and 4,200 Hz after it. Chromium's audio render thread continued during a 1.6-second main-thread stall. The adjacent 4,200 Hz marker reached **0.3505** on the output. The regression threshold is 0.02.

The bounded result contains 28 green pictures and 44,800 source samples before AAC encoding. The test decodes every picture. Red marks earlier pictures and blue marks later ones. In a second trial a normalized WAV uses a 400 Hz marker inside the result. This distinguishes the normalized recording from the proxy. Each browser trial measures peak sinusoidal amplitude in overlapping 40 ms Hann windows with an AudioWorklet connected to the audio destination. It also checks the final 300 ms sample by sample.

A Chrome 159 run using FFmpeg 7.1.5 measured the following linear amplitudes.

| Audition                                 | In-range marker | Preceding marker | Following marker | Final 300 ms peak |
| ---------------------------------------- | --------------: | ---------------: | ---------------: | ----------------: |
| Inline Finder, proxy                     |          0.3532 |           0.0041 |           0.0008 |                 0 |
| Inline Finder, same result repeated      |          0.3532 |           0.0019 |           0.0012 |                 0 |
| Clips, normalized WAV                    |          0.3502 |           0.0019 |           0.0012 |                 0 |
| Clips, repeated from continuous playback |          0.3501 |           0.0019 |           0.0010 |                 0 |

The explicit full-clip control must start at source frame 32 and make the 4,200 Hz marker detectable again. When switching back from this full recording, the test checks that the old player paused and starts its measurement 120 ms into the repeated excerpt to allow already queued device samples to drain. Separate trials measure the first play and the inline replay from the beginning.

The project row and its artifact inventory are checked before and after listening. The scenario also serves a real bounded response for another result, serves an ordinary full MP4 in place of an excerpt, delays one response across a result switch, and changes catalog data between search, navigation and continuation. A missing proxy can be restored and a rejected response retried. The consent cases check the silent cue frame on screen and the absence of a play request before consent. A phone-width dialog displays the original source range, replay and continuation together below the picture.

## Scope of verification

Node 24.22.3, pnpm 11.25.0 and Linux headless Chrome 159.0.8154.112 were used locally. The TypeScript check, production build and 535 unit tests passed. With FFmpeg 7.1.5, 23 Chromium scenarios passed, including a ten-input Studio project from creation through export. With FFmpeg 6.1.1, all 19 Finder, Clips and proposal-review scenarios passed. Across four 6.1.1 stall trials the largest following marker was 0.0012, and the final 300 ms were silent in all four.

The tests use synthetic pictures, timing marks and tones on the local owner server. AAC can add padding around an excerpt and the proxy can already contain ringing at a transition. The waveform checks establish the behavior of Chromium's audio renderer. The catalog fingerprint records the clip metadata. Integrity of the media files on disk depends on existing import and archive verification. Physical speakers, Safari and a family's judgment of a remembered voice require separate listening.

```sh
pnpm typecheck
pnpm test
pnpm exec playwright test tests/finder.spec.ts tests/listen.spec.ts tests/captions.spec.ts tests/proposal-review.spec.ts --workers=1
pnpm exec playwright test tests/local.spec.ts -g 'diez vídeos' --workers=1
```

## Two real recovered albums

1 January 2027 · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

Open a recovered copy of [the park story and its continuation](distinct-album.md) locally. In a 390 × 800 Chrome viewport, search for **voz** without including private notes. There were seven available intervals over two projects. The continuation's first match in clip 3 spans source frames 30 to 133, with 133 excluded. It contains a crowd and several audible voices. The detected speech window is short and starts partway through the activity. Listen in context before deciding to use it. The service makes no claim about who is speaking or who knows whom.

1. Play **Escuchar aquí** and save the video response outside Studio. Close it and take **Escuchar en Clips** on the same result. Decode the second response. Both had SHA-256 `f948362a67661a06d677f0a043477c38ac32003f43e00bbfc1bb60099a73a346` in the FFmpeg 7.1.5 run. Re-encodes on other hosts may differ.
2. Count decoded pictures with FFprobe. The two 854 × 480 videos contained 103 frames each. The audio track made the container duration 3.454667 s. Rounding that duration to a video frame would incorrectly report 104. A 48 kHz mono comparison of 164,800 samples with the normalized WAV, beginning at sample 48,000, gave a correlation of 0.99984 with zero lag. Sixty-four extra decoded samples followed the requested region.
3. Wait for the end, continue to the full clip, repeat and press Escape. The full clip began at 4.434 seconds. In the first trial the keyboard was left on Close then on the page body. The new modal transfers loading focus to the video, keeps focus on it when continuing, and returns to the clip search on Escape from a library result. A deliberate move to Close while waiting takes precedence. A locally opened modal returns to its own trigger. Inline listening never takes focus from the results.
4. The two keyboard checks failed on the first build and passed alongside 18 other browser scenarios after the fix. No external HTTP request or horizontal scroll in the real-media trial. This browser check cannot establish actual touch-screen or screen-reader usability.
