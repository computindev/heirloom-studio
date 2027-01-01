# Verifying a local backup while it changes

A two-revision project used to report all 20 indexed files verified when the last progress callback changed the already-read `project.json`. A two-chapter story could also report success when a callback changed the first film while verification moved on to chapter two.

Project and story verification now retain the file identities used for their checksum comparisons. For media, originals, project guides and captions, the verifier records the device, inode, size, modification time and change time from the same open file descriptor it reads. After the last checksum, it checks these identities and canonical paths asynchronously, one file at a time. Every project, standalone or nested, also rechecks its manifest, checksum list and format markers. A story rechecks its own documents and checksum list. For either type of backup, the selected folder must still resolve to the same location. Media bytes are read once per verification.

## Regression checks

The tests use short synthetic media and synchronous progress callbacks to make the changes at known boundaries. They replace a checksum list with an identical copy, edit a film without changing its size or modification time, substitute a symlink for a media directory, redirect the selected folder and edit files in a completed chapter. The baseline reported success in 11 of 13 changed-copy cases. It already detected the changed story playlist and nested checksum list.

```sh
pnpm exec vitest run tests/archive.test.ts tests/chapter-archive.test.ts --maxWorkers=1 \
  -t 'verification rejects a late change|verification follows the selected folder|chapter progress reports|only selected project media|changed bytes, missing masters|a damaged last chapter'
pnpm typecheck
```

The updated verifier rejected all 13 mutations. All 17 selected tests passed, including the existing checks for file progress, intact copies and damaged backups. The TypeScript check passed.

## What a receipt establishes

Verification samples a live local filesystem. An edit that is fully reversed before a file is first observed can go undetected. A writer can also change a file after its final metadata check, including while the remaining entries are being checked. Detection of same-size edits relies on the timestamps the filesystem reports. Keep the folder still through verification and recheck if it changes afterward. A point-in-time guarantee requires a filesystem snapshot or exclusion of concurrent writers.
