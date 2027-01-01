# Asking for another local montage

At `f6812ed`, a six-second manual film made from three demo photos and one test video produced a pending proposal with exactly the same three shots, source frames and mix. The Linux Chromium test reproduced this through **Resumen → Proponer otro montaje**.

The local Director now starts with the saved selections. It tries a different opening and closing near the film’s midpoint while keeping consecutive recording frames together. Per-shot sound, music pauses, illustrated passages and the current duration travel with their shots. The owner can discard a proposal and ask again, including after a reload. Accepting an alternate carries the comparison history forward. A separate edit starts a fresh comparison.

## The film we compared

| Version | Opening | Middle | Ending |
| --- | --- | --- | --- |
| First film | Hillside, 61 frames | Boat on lake, 48 frames | Test video, 71 frames |
| First proposal, discarded | Test video | Hillside | Boat on lake |
| Second proposal, accepted | Boat on lake | Test video | Hillside |

The browser compared both sides before approval. The original stayed available in history. Frames decoded from the centers of the three passages showed the change of opening and ending. Both MP4s contained 180 H.264 frames at 30 fps and 1920 × 1080. Both measured −14.05 LUFS. The score-only calibration mix had identical AAC bytes in both exports, with stream SHA-256 `67e988091fbff7b440b65c7d275cd51b67aaa2dbc006aadc5b2ca54bab5ca9df`. The source photos are documented in [the demo media register](../reuse.md#imágenes-de-demostración).

## Reproduce

- `pnpm exec playwright test tests/other-cut.spec.ts tests/kept-moment.spec.ts --workers=1` exercises import, discard, reload, comparison, approval and another request after approval. A single recording returns a Spanish explanation and keeps the saved film playable.
- `pnpm exec vitest run --maxWorkers=1 tests/jobs.test.ts tests/agent-intent.test.ts tests/agent-tools.test.ts` checks continuous voice across acts, per-shot attenuation, a protected photo over a voice, a changed film length, failed validation, lease recovery and MCP access to a disconnected automatic project.
- `pnpm exec vitest run --maxWorkers=1 tests/integration.test.ts tests/moment-film.test.ts` exercises FFmpeg publication, protected audio and photos, and recovery from a portable project.
- `pnpm typecheck` checks the shared project and run contracts.

The planner explores orders of existing passages. The soundtrack can meet the newly ordered images at different points. Portable backups preserve approved films and edits. The live project remembers the orders already offered. Household preference remains open.
