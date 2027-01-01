# A moment from the microphone

H94 · JTBD-01, JTBD-03 · 1 January 2027

With a six-minute handheld recording of the sky, I heard birds, a few distant sounds and several loud microphone bumps. The only choice in the first local trial used the opening with a piano score, 14 seconds entirely without the microphone. This was a defensible default. It also hid the part of this recording that made it feel like a place.

## Acceptance contract before implementation

- For a long single video with a successful local listen and no detected speech, offer one alternative using only a continuous section of original sound. Keep arrival order first and the microphone closed there. The user explicitly chooses whether to listen. Do not start playback on opening a project.
- Exclude unknown, failed, simulated and incomplete analysis. Exclude any voice, text, laugh, reserved range or private interval in this recording. Keep the existing voice decision independent. Detection can miss speech. Say this before playback.
- Use only the existing local 100 ms measurements. Prefer a section with sustained audible sound, modest variation at its edges and no prominent level spike. Avoid the first and last second. Reject insufficient length, flat digital silence, isolated peaks and excessively loud samples. Deterministic at 30 fps. No further media analysis, additional provider, guessed source description or inferred subject.
- Audition exactly the proposed interval with the source snapshot. Keep continuous visual motion and all original sound through the three acts. Check the decoded output, timing and every join. Verify another choice still works, after a switch, cancellation or a changed selection. Preserve the old project and original.

## What changed after listening

Source [Kuna Masi, file A7SIII_1569](https://archive.org/details/justin-hoot-kurdistan-handheld-kuna-masi-part1), Justin Hoot, CC0 1.0, Internet Archive access file 854 × 480, about 396.41 s. [Downloadable MP4](https://archive.org/download/justin-hoot-kurdistan-handheld-kuna-masi-part1/A7SIII_1569.mp4), SHA-256 `11862ebe7d37d2f09bac7e7af3c6e392e38f303c77b4f99a5cb61593d3fe9dc0`. The capture date is unconfirmed. I listened through the recording and reviewed the films. The sound descriptions below are my impressions. The app ranks measured signals and never labels a bird or promises the absence of speech.

| 14-second edition | Start at 30 fps | What I heard | File SHA-256 prefix |
| --- | --- | --- | --- |
| First offer | 0 | Local piano, original sound off | `686b72a1b1` |
| Smallest peaks | 10,095 | High whistles, a tap and rubbing. The meter spends 62 of 140 ticks at its floor | `fc143dd26` |
| Favor sustained sound | 2,640 | A group of calls with one cut short | `f97572fd9` |
| Prefer quieter edges as well | 2,655 | The final call resolves. I prefer the extra half second | `dfcc39a45` |

That last half second changed the listening experience more than the score. The selection keeps the 420 frames from 1:28.50 to 1:42.50. It ranks lower energy for 400 ms at both ends among similarly sustained windows. The floor of the meter can include quiet sounds. Source movement, muffled handling noise and incomplete phrases remain possible. The draft says that the detector may have missed speech.

The last run used local Bloodshot. Chromium auditioned the bounded excerpt unmuted with zero reported drops. The last export measured −14.28 LUFS and −1.61 dBTP. A separate unmuted browser played it to the end without network requests and reported one dropped display frame. Decoding showed all 420 frames at 1920 × 1080 and two channels of AAC at 48 kHz. The microphone correlation to the selected source was 0.961 over the film and 0.972 and 0.978 around its two joins. Comparing decoded luma at 80 × 45, the maximum per-frame mean absolute difference was 0.509 on a 255-point scale. No identical successive samples of the image, no black intervals and no music in the chosen cut. The 1080p export cannot recover resolution missing in the access file.

### Repeat

1. Add the MP4 as the only video in a new manual 14-second project. Use a local score with detection and discovery enabled. Keep the speaker volume low for the first listen.
2. Compare **Tal como llegó** with **Escuchar el ambiente**. Play the preview and check the stated interval before approving it. The latter should keep the microphone throughout and mute the score. Different decoder or detection versions can alter the offered interval.
3. Try the [cancelled first export](choose-again.md) case too. A retry and a new choice do different things. A deterministic browser case forces a missing input, restores it and checks the 240-frame alternative. The recording in that automated test is synthetic.

```sh
pnpm exec vitest run tests/discovery.test.ts tests/agent-tools.test.ts tests/jobs.test.ts --maxWorkers=1
pnpm exec playwright test tests/field-recording.spec.ts tests/duration.spec.ts tests/which-exchange.spec.ts tests/other-cut.spec.ts:81 --workers=1
```
