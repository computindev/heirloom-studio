# Portable local projects

## Guardar y recuperar una película

En Heirloom, termina de exportar la edición que quieras conservar. Copia el identificador que aparece después de `/projects/` en la dirección de la vista previa. Desde la carpeta de la aplicación instalada, ejecuta las órdenes con tus propias rutas.

```sh
pnpm archive export ID_DEL_PROYECTO "/ruta/disco/copia-familiar"
pnpm archive verify "/ruta/disco/copia-familiar"
```

Abre `RECUPERAR.txt` en la copia. La primera línea de instrucciones indica qué MP4 reproducir. Puedes ver las películas sin instalar Heirloom. Los nombres de archivo empiezan por el número de revisión. Si hay subtítulos, abre el SRT o WebVTT que tenga el mismo nombre que la película.

La copia contiene todo el material editable del catálogo, incluidas las tomas sin usar y su sonido. Para añadir los originales por su huella SHA-256, usa `--include-originals`. Si también quieres conservar el texto privado completo de los clips cuya voz se seleccionó en alguna edición aprobada, añade `--include-transcripts`. Los subtítulos se generan solo para diálogos que admite la vista previa de esa edición. Revisa el contenido antes de compartirlo. Los vídeos, las fotos, los originales y sus metadatos pueden identificar a las personas que aparecen.

```sh
pnpm archive export ID_DEL_PROYECTO "/ruta/disco/copia-completa" --include-originals --include-transcripts
pnpm archive restore "/ruta/disco/copia-completa" "/ruta/disco/recuperacion"
WORKSPACE_ROOT="/ruta/disco/recuperacion/workspace" IMPORT_ROOT="/ruta/disco/recuperacion/imports" pnpm dev
```

El destino de cada exportación y recuperación debe ser una carpeta nueva con un directorio padre existente. Para montar de nuevo en otro ordenador, utiliza una instalación compatible de Heirloom con sus dependencias locales y FFmpeg. La carpeta recuperada tiene su propia biblioteca. En **Vista previa** puedes reproducir la película. En **Montaje** puedes revisar versiones compatibles, aceptar una edición y exportar de nuevo. Conserva los originales por separado si necesitas volver a importarlos o indexarlos.

Si falla la verificación, conserva la copia y busca los archivos dañados en otro respaldo. Comprueba que los originales recuperados tengan las huellas indicadas en `project.json`. Si la operación se interrumpió y quedó `EN-PROCESO.txt`, repítela en otra carpeta nueva. El trabajo temporal usa una carpeta oculta contigua cuyo nombre empieza por `.heirloom-`. Mantén la copia en almacenamiento privado. Para retirar una copia, elimina la carpeta de esa copia.

## Format and recovery decisions

One local project is the unit of export. Version 1 is a directory of ordinary files. A SQLite read transaction captures the selected project and its revision rows. Completed revisions retain their cuts, frame ranges, locks, photo overlays, original-audio choices, beat grids, style, titles, credits, source checksums and verification receipts. The recorded project update time is carried as Unix milliseconds. Interrupted revisions pointing at another edit's output do not become approved versions.

| Item                          | Contents                                                                                                                                                                                                                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `project.json`                | Versioned UTF-8 manifest, 30 fps edit lists, searchable clip metadata, available source-analysis provenance, recording identities and approved history. Historical exports still in the application's playback history can survive as film-only entries when no matching edit snapshot exists. |
| `films/`                      | Independent H.264/AAC MP4 files. The receipt's SHA-256 identifies the actual bytes. Optional SRT and WebVTT sidecars belong to specific approved revisions.                                                                                                                                    |
| `media/`                      | Normalized full-resolution video masters or lossless still masters, proxies, thumbnails, source WAV tracks where available, and the exact music recordings. A source's catalog SHA-256 identifies its original bytes. Derived media have their own entries in `SHA256SUMS`.                    |
| `originals/`                  | Optional unchanged files from the project's import folders. A digest and media extension replace each original filename. Export requires every catalog source to match when including originals.                                                                                               |
| `RECUPERAR.txt`, `SHA256SUMS` | Spanish recovery instructions and a standard sorted SHA-256 list covering the manifest, instructions and all payload files.                                                                                                                                                                    |

Restore reserves a new destination and stages the recovery in a private sibling directory. It verifies each selected payload against the checksum list as it copies, then populates a fresh application database and rebuilds its normal project views. Once complete it publishes the directory with a single rename. It never accepts a manifest path as a destination. An existing directory, a missing dependency, a modified film or music file, a short master, or insufficient disk space prevents a successful export or restore. Manifest and checksum indexes are limited to 128 MiB and 32 MiB. The worker’s project filesystem requires hard-link support. All archive payloads are independent files.

The restored project opens in manual mode with FFmpeg. Provider consent, account information, credentials, command receipts, failed attempts, pending proposals, transient QA stills, caches and unrelated projects are outside the format. Historical provenance about Google Photos survives. Uncertain provenance remains unknown in the manifest and gets the conservative import-folder marker on recovery. Filename-derived clip labels become neutral source labels. Credit text, authored titles, descriptions and approved output bytes retain their personal content. A copied original retains embedded metadata such as EXIF. The archive is plaintext.

Local re-editing uses the normalized masters even if all originals have been disconnected. Re-indexing or re-importing needs original media. Imported music is restored by content hash. A built-in score keeps its selection ID and pinned recording, so the existing worker can regenerate it for a new duration. The application's history picker still applies its ordinary catalog and duration compatibility checks. Every archived revision's assembly and independent film remain in the folder.

Version 1 requires a matching technical verification receipt on each archived movie, including playback history. Older libraries containing receipt-less exports can keep their independent MP4s and their existing full-workspace backups.

The checksum list detects damage or incomplete copies. Anyone able to replace an entire archive can produce a new checksum list. Store a separate copy of the list on trusted media when provenance matters. Unlisted adjacent files are ignored during recovery. Keep independent verified copies before retiring a disk.

## Executable recovery contract

Run `pnpm exec vitest run tests/archive.test.ts --maxWorkers=1` with local FFmpeg and FFprobe. The test builds a short mixed photo/video project with synthetic calibration tones and a controlled transcript. It publishes two revisions, disconnects the source library, decodes both exported films, checks captions and private-data exclusions, restores into a new library, disconnects the recovered originals, and accepts and renders a previous edit through the normal worker. It exports and verifies the resulting third revision. Negative cases cover changed bytes, a valid but too-short master, missing files or originals, an incomplete checksum list, a symlink, a pre-existing destination and insufficient space.

Set `HEIRLOOM_ARCHIVE_PROOF` to a new directory path when running the contract to retain the two approved revisions and the restored third revision as portable archives. The contract covers the local Linux synthetic workflow. Physical disks, macOS recovery, long-term media degradation, actual family collections, multi-household attribution and subjective creative quality require separate evidence.

In the controlled Linux run, both published cuts decoded to 60 frames of 1920 × 1080 H.264 video with stereo AAC. Enabling the calibration tone from one source changed the film checksum from `7cc57c10f1dc…` to `ceca14a89402…`. The restored worker rendered the first approved edit as revision 3 and reproduced its full SHA-256. The two-revision archive contained 21 files (4.41 MB), including both source originals and two caption sidecars. These are observations from one encoding environment.
