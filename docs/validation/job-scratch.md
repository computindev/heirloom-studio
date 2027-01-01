# Recovery of private job files

A worker stages media in a new private directory on the project's volume. Before the first media write, it registers the exact directory in the local job database and holds an exclusive rollback-journal transaction on a separate SQLite guard. Each job gets its own guard. Sleeping past the job lease cannot release it. The operating system releases the lock when the worker exits, including after a hard kill.

Normal completion, failure and cancellation close the guard and attempt cleanup. Worker startup and the next media job retry abandoned directories. The collector reads only the registered locations. It checks the canonical path, the device, inode and birth time of the container, guard and work directory, and the job-specific token inside the guard. A live worker prevents the token read. A missing or replaced guard cannot authorize removal of media. Cleanup preserves unknown siblings, symlink targets, unregistered temporary directories, originals, published outputs and other active jobs. The private work directory itself is reserved for the worker's disposable files, including verified originals and partial transfers.

This uses the same local-volume requirement as the job database. If another process still holds an open media file, the operating system may delay releasing disk space or prevent its immediate removal. A later startup or job retries failed removals. A crash before registration may leave empty directories or guard metadata. No media enters them before registration. Legacy runs have no ownership record, so old temporary directories stay in place. A workspace owner moving files, replacing directories or mounting other volumes inside an active private work directory is outside this contract.

The Linux synthetic checks kill a child while it has an open guard and a partial file, then restart cleanup from two processes. They also exercise another live worker on the same project, a symlink to an original, a substituted work directory, an unrelated legacy directory, a failed registration and a failed media job. The tests use temporary files and the normal worker startup recovery function. Power loss and physical Windows and macOS volumes were not exercised.

```sh
pnpm exec vitest run tests/job-scratch.test.ts tests/jobs.test.ts --maxWorkers=1
```

## Interruption during a mixed album

Use the [1,150 distinct calibration items](large-local.md) on a local filesystem with a fresh library, one worker and no external services. Capture the job ID, attempt ID and scratch registration. When the first 50 assets have preparation receipts, record their hashes and modification times. Terminate only the disposable worker with SIGKILL. Start a clean process and wait for the same job to reach story selection under a new attempt.

In this Linux trial, the first worker stopped 11.367 s after launch with 62 files and 41,930,370 bytes of temporary work. The second process removed the registered directory 1.137 s after restarting. It recovered the same job under a new attempt at 26.084 s from initial launch. Both story suggestions were ready at 213.888 s. All 50 completed entries retained their hashes and timestamps. No staging directories or scratch registrations remained. Another browser opened the 1,150th video, the same story IDs appeared in the agent and Studio, and all 1,150 original hashes and positions matched.

These are separate recovery mechanisms. The guard stops protecting private temporary files when their process dies. Only expiration of the job lease permits another attempt. An operator can still have to free space manually if the volume cannot open SQLite at all. Test a removable macOS volume and interruption during a large original next.
