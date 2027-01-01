# Recovery of private job files

A worker stages media in a new private directory on the project's volume. Before the first media write, it registers the exact directory in the local job database and holds an exclusive rollback-journal transaction on a separate SQLite guard. Each job gets its own guard. Sleeping past the job lease cannot release it. The operating system releases the lock when the worker exits, including after a hard kill.

Normal completion, failure and cancellation close the guard and attempt cleanup. Worker startup and the next media job retry abandoned directories. The collector reads only the registered locations. It checks the canonical path, the device, inode and birth time of the container, guard and work directory, and the job-specific token inside the guard. A live worker prevents the token read. A missing or replaced guard cannot authorize removal of media. Cleanup preserves unknown siblings, symlink targets, unregistered temporary directories, originals, published outputs and other active jobs. The private work directory itself is reserved for the worker's disposable files, including verified originals and partial transfers.

This uses the same local-volume requirement as the job database. If another process still holds an open media file, the operating system may delay releasing disk space or prevent its immediate removal. A later startup or job retries failed removals. A crash before registration may leave empty directories or guard metadata. No media enters them before registration. Legacy runs have no ownership record, so old temporary directories stay in place. A workspace owner moving files, replacing directories or mounting other volumes inside an active private work directory is outside this contract.

The Linux synthetic checks kill a child while it has an open guard and a partial file, then restart cleanup from two processes. They also exercise another live worker on the same project, a symlink to an original, a substituted work directory, an unrelated legacy directory, a failed registration and a failed media job. The tests use temporary files and the normal worker startup recovery function. Power loss and physical Windows and macOS volumes were not exercised.

```sh
pnpm exec vitest run tests/job-scratch.test.ts tests/jobs.test.ts --maxWorkers=1
```
