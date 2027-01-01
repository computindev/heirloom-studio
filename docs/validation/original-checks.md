# Can a different recording pass as the one we kept?

1 January 2027 · H99 · Jobs 09, 12

A movie can play perfectly while the editor holds the wrong microphone recording. A parent might only notice after moving to a different computer and changing a title. The first regression swapped a valid 2.5-second tone for a different 2.5-second tone. Both the original project and a recovered project produced successful new private copies. Codec, sample rate and length all passed.

## Expected behavior

- Prepare each newly normalized clip from a verified original. Keep a local SHA-256 commitment to the source hash and the ordered file names and SHA-256 values for the editing master, proxy, posters and optional microphone recording. Compare it with the actual copied bytes before closing a backup. Leave no destination when this check fails. Give the owner a specific recovery message.
- Check every included edition. An archive can carry sources used only by earlier edits. Reconstruct each edition's commitments from the verified copy during restoration, both in a separate library and as a new project. Exclude project ID and editorial metadata so that a new ID and redacted descriptions or captions remain possible. Keep the old portable format and the existing media checks.
- On refresh, refuse an altered recording. Rebuilding a missing poster or index must leave healthy editing masters alone. A newly prepared photo uses bit-exact Matroska metadata to make repairs reproducible on the same encoder. Publish replacement files only if the resulting set agrees with the saved digest. A missing file on a different encoder may require the previous verified copy.
- A project saved before this change may have no receipt. Existing exports, originals and clip shape checks continue to apply. Reusing its unverified cache does not create evidence for those historical bytes. Recovery establishes the baseline from the verified archive onward. Keep the original source library. These checks cannot establish events before the baseline, identify the speaker, or authenticate an archive from an untrusted source.

## Reproduction and results

```sh
pnpm typecheck
pnpm exec vitest run tests/archive.test.ts tests/chapter-archive.test.ts tests/source.test.ts --maxWorkers=1
```

All 52 tests passed. Replacements included a WAV, a lossless single-frame FFV1 master and a JPEG in both workspaces. Each intact two-revision backup still verified. Independently deleting the photo index, one poster and then the master reproduced the approved hashes. An empty cached poster stopped intake. An earlier version of the fix failed the missing-index test because a fresh Matroska file contained new random IDs.

### Outside the test fixture

Restored the [previously prepared album](photo-detail.md) from a 49-file copy into a separate workspace. All six photos and the 845-frame recording had receipts. Independently exchanged a photo master, a poster and a preview with valid files from another photo. Reversed the stereo recording in place by reordering its 1,352,000 sample pairs, keeping its original header and exact 5,408,078 bytes. Each attempt refused a new backup. Restoring the right files made the whole private copy pass. The independent film retained SHA-256 `84fda6abca44b971c45a8f3e6466a7c1c0940bef02c0af95aad04d6f00427551`. See also the [concurrent changes](verify-in-progress.md).

### Cost of checking existing prepared files

A warm-cache intake exercise reused the [large selection](job-scratch.md) of 1,150 files, 230 distinct sources, one media worker. Verified 1,410 cache entries against a separately saved inventory. Generated the test commitments for these measurements from its previously verified sums, with 1,102,166,303 bytes of media and 30,821 bytes of JSON commitments. Ran the real MediaProbe intake in one process, with the same input order and fresh per-run deduplication. Without receipts, with receipts twice, then without gave 34.58, 32.75, 29.55 and 28.01 seconds. All 1,150 inputs matched on each pass. The source and cache digests were unchanged afterward.

The range overlaps and includes different background loads. It cannot establish a general speed difference. This measured a local cached intake with the editing files on a memory filesystem. A first import, database writes, UI, external drive latency, subsequent analysis and rendering are outside this timing. An ordinary trim or title change does not invoke this intake. Export compares the existing copy checksums without a further read.
