# Sound at the edges of a protected answer

H119 · 1 January 2027

**Proteger respuesta completa** reserves every selected microphone frame, including pauses and any context the owner includes. In the exported mix, a microphone fade can use the available recording before or after that interval. Trimming to an endpoint uses zero fade on that side. If the recording changes level exactly at the endpoint, the 5 ms transition uses the exterior part of the recording. Level changes inside the answer retain their existing smoothing.

For metering and mixing, consecutive pieces of the same recording that cross the protected interval form one audio input until the source level or music mute changes. This keeps the score ducked through a quiet pause when a picture edit isolates that pause in a shot. The render cache includes the protected source and its endpoints. Both rendering engines use this mixer.

## Scored export check

Run `pnpm exec vitest run tests/answer-sound.test.ts --maxWorkers=1`. The test generates two stereo calibration signals with a 25-frame silent pause, the project's **Ternura · Walzer** score and a 300-frame test movie. The protected source interval is [30, 150), starting at movie frame 90. The score ducks by 7 dB. The checks compare 48 kHz floating-point PCM before mastering and decode the finished movies for the split comparison.

| Edit | Measured result |
| --- | --- |
| Trim directly to both protected endpoints | All 192,000 samples per channel in the protected interval equaled the render with 30 frames of source on either side. The same held with one frame on either side. |
| Measure the first and last protected frames against the source | Both measured 0.00 dB of microphone attenuation. With the ordinary tight cut, the first measured −16.48 dB and the last −19.95 dB. The exact-shot protection used the ordinary mix and cache key. |
| Change the microphone level immediately outside a −6 dB answer | The protected PCM matched the render with a constant −6 dB setting. |
| Split out the silent pause across acts | The −6 dB microphone setting continued through the split. At source frame 120 the microphone returned to full level and the score muted. The full stereo PCM mix and decoded AAC matched the unsplit edition sample for sample. The split movie passed delivery at −14.68 LUFS and −2.01 dBTP. |
| Mute the score in both neighboring pictures | In the protected interval, the first and last 240-sample blocks matched the dry recording. The music ramps changed the scored mix near its edges. |

## Listening limits

The music follows movie time. Moving the answer can put a different chord underneath it, and neighboring music pauses can reach into it during the usual 10-frame approach or 18-frame return. Whole-film level adjustment, limiting and AAC encoding follow the source mix. They can change the level or samples in a final export when the surrounding film changes. Trimming directly against a nonzero source sample can make a hard cut audible. This regression measures timing and levels with synthetic signals. Intelligibility with family speech requires a listening check.
