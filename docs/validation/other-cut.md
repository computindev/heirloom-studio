# Asking for another local montage

At `f6812ed`, a six-second manual film made from three demo photos and one test video produced a pending proposal with exactly the same three shots, source frames and mix. The Linux Chromium test reproduced this through **Resumen → Proponer otro montaje**.

The local Director starts with the saved film. When a complete exchange starts within 15 seconds, it first tries two other photographs in the opening slot. Their holds must fit and the pair must leave the recordings, inserts, music and last picture in place. If that does not fit, the next option is another opening and closing near the midpoint while keeping consecutive recording frames together. Per-shot sound, music pauses, illustrated passages and the current duration travel with their shots. The owner can discard a proposal and ask again, including after a reload. Accepting an alternate carries the comparison history forward. A separate edit starts a fresh comparison.

## The film we compared

| Version | Opening | Middle | Ending |
| --- | --- | --- | --- |
| First film | Hillside, 61 frames | Boat on lake, 48 frames | Test video, 71 frames |
| First proposal, discarded | Test video | Hillside | Boat on lake |
| Second proposal, accepted | Boat on lake | Test video | Hillside |

The browser compared both sides before approval. The original stayed available in history. Frames decoded from the centers of the three passages showed the change of opening and ending. Both MP4s contained 180 H.264 frames at 30 fps and 1920 × 1080. Both measured −14.05 LUFS. The score-only calibration mix had identical AAC bytes in both exports, with stream SHA-256 `67e988091fbff7b440b65c7d275cd51b67aaa2dbc006aadc5b2ca54bab5ca9df`. The source photos are documented in [the demo media register](../reuse.md#imágenes-de-demostración).

## A conversation changes the result

1 January 2027 · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

In the [park collection](distinct-album.md) we exported four real alternatives. These public recordings establish neither kinship nor what a family would choose. All four decoded at 1920 × 1080 and 30 fps. S and U use FFmpeg, T and V use Bloodshot. We sampled every join, checked the centers against the selected sources and played all four outside Studio at normal speed.

| Film | What changed | Sound and independent review |
| --- | --- | --- |
| S · 180 s | A rotation opened on the close photograph. The sunset arrived before the film had finished, then the story seemed to start again. | The question and laugh moved from 4.5 to about 92.8 s. The ending retained water and small taps. −14.69 LUFS, −1.61 dBTP. |
| T · 42 s | The eruption arrived before the conversation about the time. | The conversation arrived around 22.47 s. The last second of crowd sound measured −14.73 dBFS RMS and ended abruptly. −14.45 LUFS, −1.89 dBTP. |
| U · 180 s | Photo 22 trades places with the opening picture. A smile leads into the recording. | All seven original windows kept sample alignment. −14.80 LUFS, −1.41 dBTP. |
| V · 42 s | Photo 5 puts the golden steam first. Aerial distance returns late. The centered photograph over the voice stays at frames 337–456. | Both original windows kept sample alignment. The last second returned to −37.17 dBFS RMS. −14.82 LUFS, −1.49 dBTP. |

My choice is U with the smile, and the earlier E with the aerial opening. E leaves the brightest photograph for late in the sequence. W and X in the separate owner viewing kit use U and V with an adjusted title. The original, U and W have identical AAC bytes, as do E, V and X. The S and T comparison involved different musical positions. A comparison to those mixes alone cannot establish source alignment.

- The integrated chat request **Dame una interpretación completamente diferente** and **Proponer otro montaje** reproduced both U and V, including every source, frame boundary, mix flag and insert. At 30 fps the changed picture intervals are [0, 135) and [2751, 2871) for U, [0, 104) and [937, 1022) for V.
- The four full standalone runs reported 132/5,396, 56/1,256, 114/5,396 and 30/1,256 dropped frames respectively. One tab closed under concurrent load after the first short export. We reopened both projects in a fresh browser, verified the receipt hashes and histories, then played them again. The 1,499 prior project files and 239 import files matched the pre-test inventory.
- A separate review found three reproducible failures. An ambient lead-in hid a reply after a technical split. One opening joined two parts of a sensitive exchange the owner had separated. A discarded agent proposal could appear again immediately. Regression cases now verify a timeline search, another legal order and cross-client proposal history. Invalid catalog or soundtrack errors still stop the request.

### Repeatable identifiers

| Export | SHA-256 |
| --- | --- |
| S | `e93c59c797947e3db15cd1416554b7badbd85c6bd0fe4ef98a43de25f87d834d` |
| T | `e26f87bf1e48bec8f4d790c5d5830aadae0b5750dc730671b3ec4de9b1c2cabb` |
| U | `805a1700828597a05dde86485690aac11f595f93b1d02ef2e1e4fc8f93a7f046` |
| V | `244e8c4d3f77b0ae3ca6f3e65bdf51c0bf5d3974a321390d568726ddc2e96560` |

## Reproduce

- `pnpm exec playwright test tests/other-cut.spec.ts tests/kept-moment.spec.ts --workers=1` exercises import, discard, reload, comparison, approval and another request after approval. A single recording returns a Spanish explanation and keeps the saved film playable.
- `pnpm exec vitest run --maxWorkers=1 tests/jobs.test.ts tests/agent-intent.test.ts tests/agent-tools.test.ts` checks continuous voice across acts, per-shot attenuation, a protected photo over a voice, a changed film length, failed validation, lease recovery and MCP access to a disconnected automatic project.
- `pnpm exec vitest run --maxWorkers=1 tests/integration.test.ts tests/moment-film.test.ts` exercises FFmpeg publication, protected audio and photos, and recovery from a portable project.
- `pnpm typecheck` checks the shared project and run contracts.

The planner explores orders of existing passages. The soundtrack can meet the newly ordered images at different points. Portable backups preserve approved films and edits. The live project retains the first order and 511 recent choices as hashes. Chat and agent previews are read-only until staged. Agents without both transcript and label access can still request a content-independent rearrangement. A new manual revision starts a fresh set of choices. A different order can put a resolution too early, so compare before approval. Household preference remains open.
