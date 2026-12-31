# Bloodshot child FFmpeg compatibility

Bloodshot 0.1.1 can report its version and validate a project before invoking its child FFmpeg. The version check stays a short CLI probe. Bloodshot's launcher can resolve a different FFmpeg from the one Heirloom uses for ingest and export.

The still and render commands recognize the structured Bloodshot failure for an FFmpeg `scale` filter that rejects `reset_sar`. Heirloom keeps that process output private and puts a fixed instruction in the fallback receipt. The instruction tells the owner to place FFmpeg 8 or later on the Bloodshot launcher's `PATH`. The normal fallback then renders and verifies the film. An unfamiliar failure keeps its generic diagnosis.

The Linux x64 rehearsal used independent workspaces, a generated picture and a test tone. Heirloom used FFmpeg 7.1.5 for both runs. Two launchers used the same Bloodshot 0.1.1 binary and its isolated shared libraries, with a different FFmpeg on the child `PATH`.

| FFmpeg on Bloodshot's `PATH` | Verified 45-frame result                                                                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 7.1.5                        | The Bloodshot version check passed. The still failed. Heirloom recorded the launcher instruction and published the film using its ordinary FFmpeg 7.1.5. |
| 8.1                          | The Bloodshot version check passed. Bloodshot rendered the film with its FFmpeg backend and the receipt reported Bloodshot with no fallback.             |

The automated contract runs `pnpm exec vitest run tests/engines.test.ts --maxWorkers=1`. A subprocess fixture covers the known failure in still and render, an unfamiliar error, and paths embedded in process output. Run `pnpm test:engines` with a compatible `BLOODSHOT_PATH` to verify real output from both engines. The rehearsal covers the two launchers above with the FFmpeg backend.
