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

## A two-film backup under load

The source set combines 230 different Yellowstone photographs and videos with an eight-item follow-up. Both films had five saved versions. The opening runs 180 s and the continuation 42 s. All files are credited individually in the delivered source manifests. No household recordings are involved.

A new Chromium tab opened the panel about 15 s into a real backup on the same host. At 390 px it could read the phase and a count of 25 out of 230 masters. It could not start a second backup. Samples in this run included 229 of 230 masters in the first film, 7 of 8 in the second and 655 of 1,188 files during the first film's verification. The initiating tab got a receipt at 152.177 s. The observer returned to idle. A separate operation can finish faster than the polling interval.

- Two independent backups produced the same 1,245 files and 1,682,392,222 bytes. The root checksum index was `690327e4f1a82655c9312b5e5bf0556dc5da3601bfcec843fb000f439d07ddc7`.
- Restoring from Studio took 9.45 s in this Linux memory-backed trial. The restored version opened at the player. Playing both films in order at normal speed with audio on reported 15 dropped frames of 5,400 and 5 of 1,260. It issued no external requests. The earlier one-film version was still selectable.
- A second rehearsal unpacked the delivered `Yellowstone-Historia-completa.zip` (SHA-256 `5038321d65d506f42daef26ac814b3c86e4df0b037815da093f7157765d740cc`), verified the three checksum files and used `pnpm chapters verify` followed by `pnpm chapters restore` into an empty location. All 1,181 and 44 prepared media files and ten retained exports matched. Neither library contained original media or inherited TV permissions. The empty source directories contained only the edits-only marker.

The viewing test and both restorations used separate local libraries on one computer. These numbers do not estimate USB drive speed, a physical TV's dropped frames, a network restore or power-loss recovery. This unencrypted editing copy includes unused media. Keep it private.
