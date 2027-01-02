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

## The same speech on two FFmpeg releases

The mobile journey originally required one correlation above 0.98 over the complete 4.1-second question and reply. On the first run of PR 97 this failed in CI. I reproduced the exact result using the Ubuntu 24.04 FFmpeg 6.1.1-3ubuntu5 and flite packages alongside the local Debian FFmpeg 7.1.5 installation. They synthesized different PCM for the same words. Comparing each AAC export against its own input at 12 kHz gave the following measurements.

| Measurement | FFmpeg 6.1 | FFmpeg 7.1 |
| --- | --- | --- |
| Full 49,200 samples | 0.972973 | 0.986221 |
| Best offset in a full cross-correlation | 0 samples | 0 samples |
| Lowest similarity in any of the 108 spoken frames | 0.98571 | 0.98944 |
| Gain over those frames | +2.74 to +11.62 dB | +4.19 to +11.13 dB |
| Largest RMS in any of the 15 silent frames | 0.0000064 | 0.000032 |

The two-pass master can change gain during a line. A single four-second ratio responded to that variation and let a strong word outweigh the loss of a quiet one. The browser test now compares each 400-sample speech frame separately at its unshifted timestamp with the same 0.98 requirement. In this calibrated example its amplitude must also stay between 0.8 and 5 times the original. Check every frame of the pause for RMS below 0.0001. The level bounds only apply to this fixture. The separate PCM tests retain sample-level checks before mastering. No render path or delivery threshold changed in response to the CI failure.

Reproduce with `pnpm exec playwright test tests/whole-answer.spec.ts --workers=1` and FFmpeg plus ffprobe from the same release on PATH.

Both releases also rejected four deliberately damaged decoded signals in the local analysis. A one-sample shift failed at the first frame. A 98% level cut at source frame 60 or 181 failed at that frame. Adding a 233 Hz tone of amplitude 0.00025 to frame 129 failed the pause check.
