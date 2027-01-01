# Starting Studio and the worker together

**Job** · A family should be able to start the editor on a new computer and return to the same projects after a restart. Local test runs should leave the real library alone.

**Contract.** When Studio and its worker open a new workspace concurrently, they must both see the same jobs, schema and WAL journal. Leave the regular five-second busy timeout in force. Preserve any saved rows. A transient SQLite busy response during first-time initialization may be retried within a bounded window. Other errors must surface immediately. Do not repeat an editing command, alter permissions, clear locks or replace an existing database.

In [CI on 40719d4](https://github.com/computindev/heirloom-studio/actions/runs/53069870266), importing the picture cache initialized the jobs module. Parallel test files used the same default workspace. A fresh database can require a read-to-write lock upgrade during the WAL switch. SQLite may decline that upgrade immediately even with a busy timeout. A local rehearsal reproduced eight failures with errcode 5 across 30 new databases and four simultaneous connections per database, outside Vitest. The regression contract covers both application startup and library isolation.

## Checks on Node 24.22.3 and Linux

- In Vitest, the database test makes the first connection initialize a real file and save a row while injecting one busy result on the second handle. The next attempt must see the earlier row, WAL, the normal timeout and both handles' writes. A separate disk I/O error escapes after a single attempt.
- At a barrier, four Node workers with separate SQLite handles started on each fresh file. Six sets of 30 fresh files produced zero failed initializations in 720 opens after the change. An independent one-CPU run on 20 more files used all four handles to write, verified all six tables and checked the saved rows. A pre-existing rollback-journal library retained its project, file identity and access mode when switching to WAL.
- Run `pnpm exec vitest run tests/jobs.test.ts tests/agent-intent.test.ts`. Set the three library variables to nonexistent paths in a disposable directory beforehand. They should still be absent afterward. Vitest assigns fresh workspace, import and backup roots **before** importing each test file. Explicit fixtures may then substitute their own directories.
- Startup uses short busy waits during the journal switch, with bounded backoff and a five-second retry budget. Normal schema creation and later writes still have the standard five-second busy timeout. A persistent lock or unsupported filesystem remains an error. A capture on a physical Mac and a real family library are outside this test.
