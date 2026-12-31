# Keeping the water in the cut

In Yellowstone cut C the two bursts of water began 84–85 ms after the picture cut. The old 200 ms fade had already reached about 62% gain. At −31.0 and −31.3 dBFS RMS, both sounds also escaped the original level trim.

With `softenAmbience` enabled, FFmpeg measures the selected audio once using `volumedetect`, `silencedetect` and `ebur128`. The integrated levels here were −27.6 and −27.4 LUFS. A −32 LUFS reference gives 4.4 and 4.6 dB of fixed attenuation. Whole-cut RMS limits the extra trim so a brief call in an otherwise quiet scene can pass through. The existing 10 dB cap remains.

For loud, isolated ambience the fade starts after detected leading silence, up to half the cut. The maximum attack is 450 ms and the release is 400 ms, or 600 ms at the end of the film. The score eases down and back up at the outer edges of an audible sequence. Detected speech, laughter, unscanned recordings, continuous takes and deliberate score pauses retain their existing treatment.

## Short listening trials

We used the same source WAVs, score positions and edit points on FFmpeg 7.1.5 before and after this change. Each excerpt went through the production mix and AAC normalization separately. The first excerpt covered frames 1985–2549 and the second 4097–4618 at 30 fps.

| Water enters | RMS step before | RMS step after | Interior LUFS before | Interior LUFS after |
| ------------ | --------------: | -------------: | -------------------: | ------------------: |
| 70.17 s      |        +14.3 dB |        −1.1 dB |                −18.4 |               −20.0 |
| 143.73 s     |         +6.6 dB |        +0.3 dB |                −12.4 |               −14.0 |

The step compares decoded stereo RMS 50–80 ms and 90–120 ms into each shot, on either side of the first sound. It includes the score. Interior loudness excludes 600 ms at each end. Both water sounds remain audible. Separate interview, laughter and sunset excerpts produced byte-identical PCM mixes and AAC files across the change. Normalizing the entire film can give different levels. Family listening feedback is still pending.

Run `pnpm exec vitest run tests/unit.test.ts tests/integration.test.ts -t 'energía del corte|bordes exteriores|ruido sostenido|fundido del ambiente'` for the bounds, protected cuts, score handoffs and delayed pink-noise regression.
