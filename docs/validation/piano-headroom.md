# An eight-second film that failed on its own soundtrack

1 January 2027 · H103 · JTBD-02 and JTBD-12

I selected two photographs, eight seconds, local manual mode, Bloodshot and **Nostalgia · Walzer**. Rendering stopped at 70% with “La mezcla AAC no alcanza el nivel de entrega”. No recording or external soundtrack had been added. Retrying with the same duration and music should work without compromising the audio checks.

## Why it failed

Three measured passes are usually enough. In this case the first encoded transient exceeded the peak limit. The third pass was the first to leave enough room for a small adjustment. The mixer computed the gain, scheduled it and stopped before applying it. Measurements below are from decoded AAC on FFmpeg 7.1.5.

| Attempt | Integrated LUFS | True peak dBTP | Result |
| --- | ---: | ---: | --- |
| First | −15.56 | +0.55 | Rejected |
| Lower ceiling | −15.54 | −1.21 | Rejected |
| Adjusted loudness | −15.39 | −2.25 | Rejected |
| Same envelope, +0.60 dB on PCM | −14.79 | −2.13 | Accepted |

The mixer may now finish that one pending gain adjustment on a fourth attempt. It encodes from the original PCM, rechecks the decoded AAC and still requires −15 to −13 LUFS and at most −1 dBTP. The last attempt cannot start another loudness profile. A failed check still stops publication. A separate lookahead limiter experiment missed one or both delivery limits in all five settings. The current change leaves successful earlier passes, per-recording gain limits, deliberate silence and existing approved films alone.

## Reproduction

```sh
pnpm exec vitest run tests/integration.test.ts -t 'a short piano phrase'
```

The fixture converts the score to floating point before fading, as the real editor does. Fading its integer samples first changed the waveform and triggered a different failure outside the rehearsal. The regression also verifies sample count, local waveform alignment and measured delivery on the eight-second export.

- Independent baseline at `6153df3` failed on FFmpeg 6.1.1 and 7.1.5. The same test passed after the change on both versions and on FFmpeg 8. The latter had accepted the original mix on its second pass.
- A separate local FFmpeg 7 sweep passed 93 of 93 score-only encodes. Each of the three built-in scores used 1.5, 2, 3, 3.6, 4, 5, 6, 7, 7.2, 8, 9, 10, 10.8, 11, 12, 13, 14, 14.4, 15, 16, 17, 18, 20, 22, 24, 25.2, 28, 30, 36, 42 and 60 seconds, 20 ms fade in, 200 ms fade out. This samples the available durations. It does not establish universal success.

## Retrying the original project

The two photographs of a sled are by Ilmari Hellström, Helsinki City Museum, Public Domain Mark 1.0. See the [1930](https://www.finna.fi/Record/hkm.212ee640-3466-4900-bac8-81445a47c9ad) and [1931](https://www.finna.fi/Record/hkm.5e116a0e-80df-4fe2-b9fb-0eb724e52ae7) records. In Studio I clicked **Reintentar** on the failed job, with the corrected worker and the same four-second holds. At frame 120 the girl went from riding in the sled to standing behind it. The two midpoint images correlated at 0.996 and 0.998 with the corresponding scans. There were no other picture changes above five grey levels at 320 × 180. Both stills are intentional.

- **REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED**. The MP4 contained 240 frames of 1920 × 1080 H.264 at 30 fps and eight seconds of 48 kHz stereo AAC. Both streams began at zero and no display rotation was present. The melody stayed clear through the return to the low chord. Against the original music, three one-second windows at the beginning, middle and near the end peaked in correlation at zero sample offset. No 200 ms block fell below −65 dBFS.
- Offline Chromium finished the film unmuted. It reported seven dropped frames during screenshots. Separate FFmpeg decoding yielded all 240 frames. The approved chapter backup opened in a clean library with the same SHA-256, `966095ed46d12a87140c6563c0eee72236e95a5bc67c4c860df26655bf40cb67`.
- **HUMAN_VALIDATION_PENDING**. No source voices were present, no physical television was used and no person depicted or museum endorsed this edit.

