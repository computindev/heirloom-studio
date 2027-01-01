# Choose a different part of a recording

H96 · JTBD-02, JTBD-05 · 1 January 2027

**When a scan starts on film leader, I want to point to where the story starts and try that whole section, so that I can see what I am giving my family.** Studio opened the 1912 California scan with grey frames and transport marks. Changing just the last shot retained more than nine seconds of leader. Moving all three sections with individual frame offsets is too much work.

## Acceptance before implementation

- In a continuous film taken from one longer video without an audio stream, find another start in the original by picture and elapsed time. Include a narrow-screen keyboard path. Never require converting 1:10 to frames. Show the viewer the frame they chose and the exact source interval. Keep the current edit and the selected position separate until the owner chooses to try it.
- Translate every section by the same number of frames, without changing any cut length, ordering, finish settings or source. The last valid start retains the very last frame. No new music, labels, external requests or provider inference. Disable replacement when a shot is protected. Never switch an audible recording, cutaway, photo or discontinuous edit this way.
- Use existing draft, undo, redo, discard, recovery and save mechanisms. Stale frames, a missing proxy or a broken preview must leave the current arrangement intact. Do not offer a different picture while a seek is unresolved.
- Use the licensed sequoia scan. Compare the first cut, the manual change at frame 2115 and a new continuous passage near the people and the tree. Check every boundary against the selected media, decoded silence and playback outside Studio. Keep the original and previous editions.


## Results

**Studio** · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED. The [California source](archival-silence.md) is an archival example with no inferred family relationship. First the owner kept a 312-frame piece of leader. Then a single change to 1:09,40 shifted all three 104-frame cuts. The frame picker at 320 and 1150 CSS pixels showed the trunk first and the small visitors last. Invalid input 3:60 stopped the action. Deshacer restored the opening and Rehacer restored the new start. Only **Guardar y exportar** created revision 4. The previous three films remained in history.

| Edition | Source, end exclusive | Decoded samples per channel | MP4 SHA-256 |
| --- | --- | ---: | --- |
| Carrete | [0, 312) | 499,712 | `83efa4acd5` prefix |
| Al pie del árbol | [2082, 2394) | 499,712 | `36116f3914dc44c2539273b4e64a795c97c4b1141be6bed78e809f888d060158` |

Both 1080p Bloodshot deliveries had zero-valued left and right channels. At 96 × 54 gray, the largest mean absolute luma difference per frame between the new cut and normalized original was 0.217 or less, including frames 103–104 and 207–208. Against the lower-resolution proxy it was below 1.124. Chrome reported seven display drops on the first and two on the second while capturing their offline playbacks. The decoders found all 312 frames in each file. The new passage opens directly on a trunk. A downward reveal puts the figures in view by 3.4 s. The image then stays nearly still, grain and flicker intact. An independent visual review favored this version and noted the abrupt ending. The offline study gives source credit and asks viewers when they notice the scale.

**Recovery** · A readable two-second proxy stood in for a six-second recording. Initially its first picture allowed applying a three-second range. The regression now requires a matching frame count inferred from duration before activating either endpoint. A damaged frame elsewhere can still go undetected. Manual retry uses a fresh URL and returns focus to the start field. The keyboard path at 320 px kept frame 179, saved a verified film and left the first output available in history. The preview is the source frame before color, titles and transitions.

**Agents** · [Local director syntax](../agentes-cli.md#elegir-un-tramo-de-la-grabación) uses the identical frame parser and translation. The CLI read start 2082, length 312, last start 5614 and proposed moving back to [0, 312) without writing. On the companion protected film the CLI returned `kept_moment` with `preserve_moment`. Local owner chat at 375 px made and undid a one-second proposal, then explained the protection in the other film. Both manifests stayed byte-identical. No remote requests. A framed MCP test also submitted the candidate to review and kept the approved revision unchanged. Simulated provider responses that replaced a full move with a single-shot change, or vice versa, failed. No live provider or human trial.

```sh
pnpm exec vitest run tests/unit.test.ts tests/clip-search.test.ts tests/agent-intent.test.ts tests/agent-tools.test.ts tests/agent-byok.test.ts --maxWorkers=1
pnpm exec playwright test tests/recording-window.spec.ts --workers=1
```
