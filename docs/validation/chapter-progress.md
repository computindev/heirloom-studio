# Following a chapter backup

In the original Studio exercise, a five-revision opening chapter contained 230 distinct editing masters. The panel still showed only “Copiando capítulo 1 de 2” after 150 seconds, while the exporter was decoding those masters. The server eventually completed the backup.

Open **Vista previa → Abrir capítulos → Guardar historia aprobada**. Opening the panel checks whether the opening project already has a backup in progress. Starting a fresh copy takes a separate press of **Guardar los 2 capítulos** for a two-chapter story. While a backup is running, a second window can follow the same operation by opening the panel. The button identifies a project-only or full-story copy and stays disabled until the server releases the project.

Chapter numbers identify the chapter currently being processed. During copying, the bar first counts files already copied and then distinct editing masters already checked. A master used in several saved edits is decoded once per chapter. During verification, the bar counts files whose checksums have been checked, including the documents already checked before the media pass. Each stage has its own denominator. A screen reader can announce a chapter or stage change and inspect the bar for its completed count.

Only the window that requested the backup receives the verified folder receipt. A returning owner can look for the finished folder in **Mis proyectos → Recuperar una copia**. There is no saved browser state. A closed panel does not poll. The CLI continues to print one line per chapter and phase.

## Regression checks

```sh
pnpm exec vitest run tests/chapter-archive.test.ts tests/archive.test.ts --maxWorkers=1
pnpm exec playwright test tests/chapters.spec.ts --workers=1
```

The archive fixture checks the entire counter sequence against the actual media inventory, including a master reused across versions. It also checks the project lock from the moment an owner requests either kind of copy. The phone browser fixture reopens the panel over a simulated active copy, inspects the accessible count on the last chapter, follows a project-only copy and verifies that an observer receives no success receipt.

The focused run passed all 33 archive integration tests, the Chromium phone contract and the TypeScript check.
