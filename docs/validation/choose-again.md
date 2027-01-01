# Choose another story after an interrupted first export

## Acceptance

1. In local discovery, choose one of at least two offered stories. Cancel its first export, or let that export fail. Studio offers **Reintentar** and **Elegir otra historia**. Retry keeps the chosen edit.
2. Return to the choices with the import folder disconnected. The same story IDs, previews, source intervals, sound choices and beat grid are available. Opening the picker requires no worker, export, provider or import. Choosing a different story queues its export only after approval.
3. A local CLI client with write permission can reopen the same menu using the interrupted run ID and expected revision. Read-only and proposal-only clients cannot do so. Repeating an accepted command returns its original receipt.
4. Reopening creates a fresh picker run and revision. Another tab's old story choice, retry or save and a late worker update cannot replace it. If a retry or edit wins the race, reopening must leave it intact.
5. A single offered story, an unrelated failure, an active job, a retried export, a proposal, a saved edit and a previously published film stay outside this action. Studio protects the current tab's unsaved draft. Older interrupted exports without a saved menu retain Retry.

## Reproduction

In Studio, open the interrupted project, select **Elegir otra historia**, compare the album stories and approve a different one with **Crear esta película**. To keep the first choice, select **Reintentar** on the interrupted project.

For the local CLI, read the project to get its current revision and run ID. When `canReopenStories` is true, submit the following command with those values and a fresh command ID.

```sh
pnpm --silent agent command --write '{"action":"reopenStories","projectId":"PROJECT","commandId":"UNIQUE","expectedRevision":1,"runId":"INTERRUPTED_RUN"}'
```

Read the project again to compare the restored story IDs. Submit `chooseStory` with the new revision, picker run ID and desired story ID.

The selected export keeps a local copy of its offered stories, including any bounded voice previews. This lets an older picker opened before an upgrade keep exactly the options it showed. The saved menu belongs to one export run. An older export that had already discarded its options cannot establish which alternatives the family saw.

The focused job tests exercise cancellation, failure, both command race orderings, receipt replay, disconnected originals, changed edit/catalog/grid data and CLI write permissions. They use synthetic story options and the real SQLite command and worker-lease boundaries. The following command runs them.

```sh
pnpm exec vitest run tests/jobs.test.ts -t 'ofertas exactas|reintento mantiene|elección no sustituye|contenido de|sola historia' --maxWorkers=1
```

## Independent handheld trial

Used the [licensed field recording](listen-to-the-place.md) and a 320 px browser. Stopped the worker and put the original import directory out of reach after preparation. Twice queued the piano film, cancelled and reopened the same two offers. The menu became available without a worker, reimport, additional analysis or external connection. The saved story identifiers, edit ranges, microphone choices, catalog and beat grid matched. The owner could still audition the bounded source while the import was disconnected. Restored the directory before restarting the worker. Choosing the second offer produced a 420-frame film with the selected original sound. The ordinary failure path with a missing master is also covered in `tests/field-recording.spec.ts`.

This tests an already running server with a disconnected folder. The app still needs local access to the project workspace and prepared files. It does not establish that an external disk is available on a cold start.
