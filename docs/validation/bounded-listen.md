# Listening to one shared passage

In **Propuesta pendiente**, **Escuchar guardada** and **Escuchar propuesta** play the intersection shown in **Nivel del original por toma**. Both start on the same source frame. Each uses its own microphone level and movie position for the score. At the end, the playhead rests on the last shared frame, including when **Repetir toma** is active. The ordinary transport and scrubber still open the full preview.

The owner server checks the project, catalog, pending proposal and exact source interval against both edits. It encodes only the selected proxy pictures and microphone samples. It takes microphone samples from the normalized WAV when available, with the selected proxy audio as a fallback. A stored score is cut at the saved or proposed movie position. When an edit changes a built-in score’s duration, the browser worker advances its room response from movie zero and returns a stereo WAV containing only the requested samples.

The player waits for the bounded resources before starting. A stale catalog, incomplete picture or audio track, or ordinary full-proxy response stops preparation and offers a retry. The server checks picture frame counts and pre-encoder PCM sample counts before returning the excerpt. Switching selections cancels pending fetches and releases object URLs. The owner server streams FFmpeg output into memory with a four-process ceiling, a 90-second limit per encode and a 48 MiB output limit. Requests are limited to 18,000 shared frames. A busy server returns HTTP 429. The route writes no media or project state to disk.

## Chromium stall measurement

The fixture uses a four-second synthetic recording at 30 fps and a 48 kHz tone track. Only source frames 41 through 72 are green. The preceding pictures are red and the following pictures are blue. The test decoded all 32 returned pictures. Each was green.

The 32 shared frames occupy movie frames 21 through 52 in the saved edit and 30 through 61 in the proposal. A microphone marker sounds at 400 Hz in the WAV and at 900 Hz in the fallback proxy. The score has a 1,500 Hz section unique to the saved window, a shared 1,800 Hz section and a 2,200 Hz section unique to the proposal. Four other frequencies mark excluded microphone and score regions.

With both players running, the test blocks the browser’s main thread for 1.6 seconds. An AudioWorklet on Chromium’s audio render thread records the combined signal sent to the audio destination. It measures peak sinusoidal amplitudes in overlapping 40 ms Hann windows. These are linear signal amplitudes. The final 300 ms are also checked sample by sample.

| Audition                 | Microphone marker | Shared score marker | Largest of four excluded markers | Final 300 ms peak |
| ------------------------ | ----------------: | ------------------: | -------------------------------: | ----------------: |
| Saved, normalized WAV    |            0.3551 |              0.0559 |                           0.0019 |                 0 |
| Proposed, proxy fallback |            0.1247 |              0.0559 |                           0.0013 |                 0 |

The ordinary full-preview control uses the same proxy, recorder and stall. Its 4,200 Hz microphone marker measured 0.1246. The same marker measured 0.0003 in the proposed excerpt. The bounded test also checks the last movie frame and both media elements’ paused state, decoded picture count, per-side score markers, approval state, revoked URLs and a byte-for-byte comparison of the stored project. Artifact names and contents match before and after each listening action. Eight simultaneous requests exercise the capacity limit and a subsequent request succeeds. A shortened score and a shortened proxy were rejected. Restoring the proxy and retrying completed playback. A replay of an ordinary full-video response also left both sources unloaded.

## Listening after recovery

A 390 px owner opened a clean restore of edit I with 230 distinct source files. In Director, the owner requested the original levels for takes 16 and 29 and auditioned each saved and proposed excerpt. The server returned all four video and four score passages with the bounded-media header. The source intervals were frames [57, 236) and [185, 351). Both pairs stopped at movie frames 2,140 and 3,741 respectively. The saved microphone levels were −9 and −6 dB. Both proposed levels were 0 dB.

Discarding the proposal left revision 3, the inventory of 1,187 artifacts and the approved MP4 digest (`5644226dcc56d9e7401ad1caba82c077776f37a68e9dc480f0436271c6db1f63`) intact. The test browser made no external requests. This verifies the controls and timing on a restored film. The separate synthetic stall test measures the signal at the audio destination.

One trial returned HTTP 404 for an imported track that ended 200 samples before its final movie frame. Import rounds the duration to the nearest frame. Like export, audition now completes that fractional frame with silence. Tests accept shortages of 200 and 800 samples at the declared end only. They reject 801 samples, a missing part of an interior excerpt, and any such shortage in a generated score. The recording length check remains exact.

## Limits of the measurement

The sample interval is cut before the excerpt’s AAC encoding. AAC may add packet padding. A compressed source can already contain energy from a nearby transient inside a selected frame. In a separate 96 kb/s AAC probe, seven alignments placed tones around a digitally silent 32-frame interval. FFmpeg’s decoded proxy contained ringing within the first or last 10 ms of the interval. Reading the normalized WAV avoids that additional proxy encoding stage. Any ringing already present in the recording remains part of its decoded samples.

During a main-thread stall the displayed overlay and changing mix gains can hold their last in-range values. The measurements cover Linux headless Chrome 159 and FFmpeg 7.1.5 with synthetic recordings. Physical speakers, Safari and phone backgrounding were outside this run.

## Reproduction

The production build, TypeScript check, 533 unit tests and seven Chromium scenarios passed. The integration run covered 73 cases before the final progress parser correction.

The hosted job first failed in both video auditions. With the Ubuntu 6.1.1 binary, a valid 32-frame excerpt reported `frame=0` at startup and `frame=32` with `progress=end`. Reading the first value discarded the video. The same fixture passed on Debian FFmpeg 7.1.5, which reported the final count alone. The reader now requires the completed record and exactly 51,200 sample pairs in this fixture. It rejects unfinished reports, a short picture and either one missing or one extra sample. Both source paths (separate normalized WAV and embedded sound) and the same seven browser scenarios passed on both versions.

The proposal review suite also covers keyboard access at phone widths, a synthesized score sliced to 80 movie frames (128,000 stereo sample pairs), hidden-tab pause, side switching and ordinary full-timeline seeking. A separate boundary check cut single frames at source positions 0, 29, 30 and 41 and the last four frames of a five-second recording. It covered the WAV, proxy and 44.1 kHz variable-bitrate MP3 score paths. The score unit compares the bounded PCM byte for byte with the corresponding portion of a full render.

```sh
pnpm typecheck
pnpm build
pnpm test
pnpm test:integration
pnpm exec playwright test tests/proposal-review.spec.ts tests/music-bridge.spec.ts tests/quiet-return.spec.ts tests/recording-check.spec.ts --workers=1
```
