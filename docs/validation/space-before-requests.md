# Project space before a paid request

Studio shows the space for the first film’s stereo mix beside automatic-mode consent. The duration control updates the amount. The worker checks the project volume before preparing a new automatic film. It checks again after a provider cache miss and before every transport attempt, including a retry after a transient response. A failed check identifies the local write, the bytes required, the bytes reported available and the disk on which to free space. Studio offers **Reintentar**. The local agent returns the same Spanish guidance in `spaceNotice` on the failed project and wait responses.

The worker reuses the album’s existing clone fallback and the project-local scratch directory. [Large local albums](large-local.md) · [Private job files](job-scratch.md)

## What the measurement covers

- Both renderers use a 48 kHz stereo float32 mix for a fresh automatic film. At 30 fps its PCM payload takes 12,800 bytes per frame. A four-second mix takes 1,536,000 bytes before its WAV header. A paid direction that only proposes a change to an existing cut can run without space for a new mix. The same applies to a targeted retry while other clips remain pending and to an older partial catalog whose target still exceeds its available footage.
- A generated score checks its WAV byte count before opening the file. The worker moves the completed private score to its project artifact on the same volume. Media originals and imported soundtracks first try a filesystem clone. If cloning is unavailable, the worker measures the selected file against free space at the temporary destination before opening a streamed copy. It verifies the copied content against the selected original. Identical clips can still share preparation.
- At export, the shared track encoder checks the actual edit length immediately before writing its float mix. If mastering needs a second simultaneous reference mix, the check covers both PCM payloads. A verified cached MP4 and the archival digital-silence encoder bypass this write.
- Valid provider results from the local cache require no new send or storage estimate. When a fresh result alone is required, a volume reporting zero available bytes stops the send. The response size is unknown until the provider answers.
- Each comparison concerns a specific write. Import storage may be on a separate disk. Shared blocks, other jobs, quotas and reclaimable space can change the result. The measurements exclude other simultaneous snapshots, editing masters, proxies, temporary encodes, final output and database writes. A successful check makes no reservation. If the filesystem cannot report usable block counts, the worker attempts the operation and retains normal storage-error handling. A physically full volume may also prevent SQLite from recording the error.

## Bounded Linux trials

1. A real three-second project with a generated score and a synthetic still used a fake project-volume report of 4,096 available bytes. On baseline `e71bdb1`, the worker wrote the score once, sent two simulated provider requests and completed the film despite that report. With the check, it called neither, preserved the original and reported the shortage to the agent without exposing the album label. On retry with the measurement unavailable, the same project produced a 90-frame film using a simulated image description and director answer.
2. A fake 503 response changed the free-space report from 4,096,000 to 4,096 bytes. The transport saw exactly one call during the failed attempt. Restoring capacity allowed the pending analysis to finish. Reading the validated result again succeeded with zero reported space and no additional call.
3. A simulated cross-device clone failure with one byte less than the original required stopped before the streamed snapshot. The temporary directory was empty afterward. A simulated successful clone let the same original open on retry without applying the streamed-copy size requirement.
4. In Chromium at 390 × 844, changing three seconds to four changed the Spanish estimate from **1,152 MB** to **1,536 MB**. With 4,096 bytes reported free, the failed project displayed its 1,536,000-byte floor and a retry button. The page and viewport both measured 390 pixels wide. Increasing available capacity and clicking the button produced a four-second, 120-frame FFmpeg export of a synthetic test pattern. The owner saw one vision response and one direction response in the usage total.
5. A seven-second synthetic stereo WAV exceeded the three-second mix floor. With one byte less than the track size free and a simulated cross-device clone failure, the worker opened no destination stream, staged no artifact and made zero provider calls. The import stayed byte-identical. On retry, a simulated successful clone at the same reported capacity yielded a verified 90-frame film with two mock responses.
6. With zero bytes reported free, temporarily removing the publication receipt for a synthetic 90-frame film forced a fresh export. The worker reported the 1,152,000-byte mix requirement and retained the approved output. Restoring the receipt at the same capacity reused the same MP4 with no further provider calls.

After integration with `438b15a`, the seven focused suites passed 45 checks. Another 26 passed across renderer contracts, the voice-reply export and restore, and reuse of a saved soundtrack after the source moved. The mastering fixture stopped before encoding when one 1,152,000-byte mix fit but the edit and its reference required 2,304,000 bytes together. TypeScript and formatting passed. The trials used local fixtures, mock transports and simulated capacity. Physical APFS clones, purgeable space and a full removable drive remain unverified.

```sh
pnpm typecheck
pnpm exec vitest run tests/album-import.test.ts tests/ai-signals.test.ts tests/provider.test.ts tests/job-scratch.test.ts tests/score.test.ts tests/index-retry.test.ts tests/draft-file.test.ts --maxWorkers=1
pnpm exec vitest run tests/engines.test.ts tests/voice-note.test.ts --maxWorkers=1
pnpm exec vitest run tests/source.test.ts -t "la revisión conserva su música" --maxWorkers=1
```
