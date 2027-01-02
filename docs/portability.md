# Portable local projects

For a project made from relatives’ contributions, the independent private-copy option preserves source credits, accounts and later clarifications. [Offline family contribution workflow](validation/family-contributions.md)

## Guardar y recuperar una película

1. En **Vista previa → Guardar una copia privada** elige si deseas añadir los archivos importados, las transcripciones o las notas de **Recuerdos entre años**. Las opciones empiezan desmarcadas. La de notas solo aparece si hay notas guardadas para los originales de las versiones de este proyecto. Pulsa **Crear copia en este equipo** y espera a **Copia verificada**.
2. Pulsa **Copiar ruta**. En Finder pulsa ⇧⌘G y pega la ruta. Lleva la carpeta completa a un segundo disco privado. Una copia en el mismo equipo no te protege si se pierde el equipo.
3. Para volver a editar en este Mac o en otro, abre **Mis proyectos → Recuperar una copia**. Copia la carpeta completa del respaldo dentro de la ubicación que indica el estudio. Pulsa **Actualizar lista**, elige la copia y comprueba el nombre, el número de versión y cuántas notas privadas incluye.
4. Pulsa **Recuperar como proyecto nuevo** y luego **Ver película recuperada**. La copia se verifica de nuevo antes de añadir la película a tu biblioteca. Los cambios se guardan en un proyecto independiente. En **Comparar con otra exportación** puedes ver y descargar una película anterior y los subtítulos guardados. La recuperación inicia en modo local y no concede acceso a otras personas ni pantallas.

### Si cambia una toma o una grabación

Si Heirloom indica que cambió la huella de una toma, conserva los originales y la última copia verificada. Recupera esa copia como un proyecto nuevo y revisa el sonido y las imágenes antes de volver a editar. Una película que todavía se puede reproducir puede tener una grabación dañada en los archivos de edición.

Los proyectos anteriores a este control pueden carecer de huellas de edición. Al recuperar una copia verificada, Heirloom toma como referencia los archivos de esa copia. [Alcance y pruebas](validation/original-checks.md).

### Conservar las notas de Recuerdos entre años

Marca **Incluir … notas privadas** para llevar contigo las fechas, eventos, temas y fuentes que anotaste, incluso las fechas aproximadas y las notas que excluiste de las sugerencias. Las notas se guardan sin cifrar en `project.json`. Cualquier persona con la carpeta podrá leerlas. Puedes incluirlas aunque no copies los originales ni las transcripciones. Si cambian mientras eliges qué incluir, cierra y vuelve a abrir **Guardar una copia privada** para revisar la selección.

Al recuperar, abre **Clips → Recuerdos entre años** para revisarlas. Solo las notas de los originales del catálogo actual pueden generar ideas. Se conservan las exclusiones de cada nota. Las ideas descartadas pueden volver a aparecer en Clips. Para permitir sugerencias en **Mis proyectos**, activa **Sugerir en Inicio con fechas y miniaturas** en el proyecto recuperado.

Las notas que no correspondan a ninguna versión de la copia quedan en el proyecto de origen. Para conservar también esas notas, usa **Descargar notas** desde **Recuerdos entre años**. Borrar las notas en el estudio no modifica las copias anteriores. Si ya no las necesitas, elimina también esas carpetas y los archivos JSON descargados.

### Ubicación de las copias

La ubicación habitual es `~/Heirloom/Copias`. Para usar otra, define `HEIRLOOM_BACKUP_ROOT` en el archivo `.env` y reinicia el estudio. Usa una carpeta privada que ya exista, con ruta absoluta, fuera del código, la biblioteca y las importaciones. Si está en un disco externo, conéctalo antes de empezar. La aplicación no crea una carpeta alternativa si falta ese disco.

Las copias contienen material privado sin cifrar. Pueden incluir voces que no se oyen en la película, tomas descartadas, títulos, créditos y metadatos. Quien reciba la carpeta podrá consultarlos. Para compartir solo el resultado, usa **Descargar MP4**. Las imágenes que Fotos convierte de HEIC a JPEG se guardan tal como llegaron al estudio. Conserva también los archivos de cámara.

**Antes de compartir.** Los MP4 descargados con versiones anteriores y las copias privadas de edición pueden conservar la ubicación de la cámara, incluso si excluiste los originales. Para compartir una película antigua, vuelve a descargarla en **Vista previa** o usa **Crear una copia para ver en familia**. El estudio comprueba los datos de cámara y los capítulos internos del contenedor y prepara una copia sin esas etiquetas si hace falta. Mantiene intacta la edición guardada. El lugar puede seguir siendo reconocible en las imágenes, las voces, los nombres de archivo y los textos. Revisa el resultado y acompáñalo con los créditos necesarios.

### Biblioteca independiente desde la Terminal

Si prefieres una biblioteca independiente, abre Terminal en la carpeta del código de Heirloom. Copia el identificador que aparece después de `/projects/` en la dirección de la vista previa. Sustituye las rutas en los ejemplos.

Al abrir el estudio desde Finder, la aplicación usa los datos de `~/Developer/heirloom-studio` si contiene el proyecto. En otro caso los busca en `~/Library/Application Support/Heirloom Studio/Biblioteca`. El código del DMG se extrae en `~/Library/Application Support/Heirloom Studio/versions/<versión>`. Con el DMG suele ser más sencillo guardar la copia desde la interfaz. Desde la carpeta del código, para usar la misma biblioteca que Finder en la Terminal, indica las rutas de esa biblioteca, incluidos los cambios de tu `.env`.

```sh
DATOS="$HOME/Developer/heirloom-studio"
if [ ! -f "$DATOS/package.json" ]; then
  DATOS="$HOME/Library/Application Support/Heirloom Studio/Biblioteca"
fi
RUTAS="$(node mac/locations.mjs "$DATOS")"
WORKSPACE_ROOT="$(printf '%s' "$RUTAS" | node -p 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).WORKSPACE_ROOT')"
IMPORT_ROOT="$(printf '%s' "$RUTAS" | node -p 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).IMPORT_ROOT')"
export WORKSPACE_ROOT IMPORT_ROOT
```

```sh
pnpm archive export ID_DEL_PROYECTO "/ruta/disco/copia-familiar"
pnpm archive verify "/ruta/disco/copia-familiar"
```

Abre `RECUPERAR.txt` en la copia. La primera línea de instrucciones indica qué MP4 reproducir. Puedes ver las películas sin instalar Heirloom. Los nombres de archivo empiezan por el número de revisión. Si hay subtítulos, abre el SRT o WebVTT que tenga el mismo nombre que la película.

La copia contiene todo el material editable del catálogo, incluidas las tomas sin usar y su sonido. Para añadir los originales por su huella SHA-256, usa `--include-originals`. Si también quieres conservar el texto privado completo de los clips cuya voz se seleccionó en alguna edición aprobada, añade `--include-transcripts`. Para añadir las notas privadas de este proyecto, usa `--include-notes`. Antes de recuperar, `pnpm archive verify` indica cuántas notas se guardaron sin mostrar su contenido. Los subtítulos se generan solo para diálogos que admite la vista previa de esa edición. Si elegiste inglés o español, las nuevas copias con subtítulos conservan ese dato por versión. Usa una versión actualizada de Heirloom al recuperarlas. Las copias antiguas sin etiqueta de idioma se reproducen sin atribuirles uno. Revisa el contenido antes de compartirlo. Los vídeos, las fotos, los originales y sus metadatos pueden identificar a las personas que aparecen.

```sh
pnpm archive export ID_DEL_PROYECTO "/ruta/disco/copia-completa" --include-originals --include-transcripts --include-notes
pnpm archive restore "/ruta/disco/copia-completa" "/ruta/disco/recuperacion"
WORKSPACE_ROOT="/ruta/disco/recuperacion/workspace" IMPORT_ROOT="/ruta/disco/recuperacion/imports" pnpm dev
```

El destino de cada exportación y recuperación debe ser una carpeta nueva con un directorio padre existente. Para montar de nuevo en otro ordenador, utiliza una instalación compatible de Heirloom con sus dependencias locales y FFmpeg. La carpeta recuperada tiene su propia biblioteca. En **Vista previa** puedes reproducir la película. En **Montaje** puedes revisar versiones compatibles, aceptar una edición y exportar de nuevo. Conserva los originales por separado si necesitas volver a importarlos o indexarlos.

Si falla la verificación, conserva la copia y busca los archivos dañados en otro respaldo. Comprueba que los originales recuperados tengan las huellas indicadas en `project.json`. Si la operación se interrumpió y quedó `EN-PROCESO.txt`, repítela en otra carpeta nueva. El trabajo temporal usa una carpeta oculta contigua cuyo nombre empieza por `.heirloom-`. Mantén la copia en almacenamiento privado. Para retirar una copia, elimina la carpeta de esa copia.

## Una historia en capítulos

1. Exporta las películas en proyectos distintos. En el proyecto de apertura entra en **Vista previa → Abrir capítulos**. Elige la exportación de apertura. Para el siguiente capítulo selecciona el proyecto y su exportación. Puedes elegir una versión anterior en ambos casos. El código de copia distingue dos exportaciones de una misma versión y aparece también en la vista previa. Revisa los títulos y escribe los créditos que quieras conservar.
2. Pulsa **Preparar vista previa**. Mira y escucha la propuesta. **Descartar propuesta** conserva el orden aprobado. **Aprobar capítulo** añade lo que acabas de revisar. Si la historia cambia en otra ventana, actualízala antes de decidir. La aprobación no autoriza ninguna pantalla.
3. En **Ver historia aprobada**, usa **Versión de la historia** para volver al principio o ver los capítulos que ya has aceptado. Puedes descargar cada película por separado. Una copia descargada queda bajo el control de quien la recibe.
4. En **Guardar historia aprobada**, guarda todos los capítulos, incluso si estás viendo una versión más corta. Guarda la carpeta completa en un disco privado. Puedes abrir `HISTORIA.m3u` con un reproductor de listas o consultar `RECUPERAR.txt` para ver los MP4 en orden. Para mostrar solo una película, comparte exclusivamente su MP4.
5. En un equipo con una versión compatible de Heirloom, coloca la carpeta completa dentro de la ubicación de copias. En **Mis proyectos → Recuperar una copia** elige la historia. Revisa el número de capítulos y pulsa **Recuperar como historia nueva → Ver historia recuperada**. Se recuperan proyectos independientes con identificadores nuevos, en modo local y sin permisos de TV.

**La carpeta es privada y no está cifrada.** Cada proyecto conserva sus ediciones terminadas, la música y el material de montaje, incluso tomas descartadas y voces sin usar. La historia sigue reproduciendo exactamente la versión aprobada. La última edición del proyecto puede ser distinta. Si la última edición se canceló o falló, se conserva la última terminada disponible.

No se incluyen los archivos de cámara, las notas privadas, los subtítulos, las transcripciones, las propuestas pendientes ni los permisos de acceso. Conserva tus originales. Usa además **Guardar una copia privada** por proyecto para conservar sus elementos opcionales.

### Compartir una historia para ver en familia

En **Vista previa → Abrir capítulos**, abre la historia aprobada y elige la versión. En **Crear una copia para ver en familia** comprueba los títulos y créditos. Si quieres compartir una traducción local, pulsa **Revisar subtítulos** y marca las pistas después de leerlas. Las voces y cualquier texto ya grabado en la imagen siguen en las películas.

Confirma que quieres entregar una copia permanente sin cifrar. Se guarda en **Historias para otra casa**. Comparte solo la carpeta indicada. La persona que la reciba debe conservarla completa y abrir `Ver.html`. Si el navegador bloquea los archivos locales, puede abrir `film.mp4` en cada carpeta numerada y elegir `captions.vtt` cuando exista. El archivo `LEEME.txt` explica cómo comprobar la copia y autorizar las películas en su propio Heirloom TV.

La copia para ver en familia no sirve para seguir editando. Quien la reciba puede conservarla y volver a compartirla. Si quieres poder retirar el acceso, elige un permiso de **Ver en TV**. [Comprobaciones del reproductor](validation/chapter-viewing.md).

### Recuperar una historia desde la Terminal

Usa el identificador del proyecto de apertura y rutas nuevas para los destinos. No cierres el estudio mientras haya un trabajo en curso. Antes de iniciar otra biblioteca, ciérralo y mantén las dos variables de la biblioteca recuperada en la misma terminal.

```sh
pnpm chapters export ID_DEL_PROYECTO_DE_APERTURA "/ruta/disco/historia"
pnpm chapters verify "/ruta/disco/historia"
pnpm chapters restore "/ruta/disco/historia" "/ruta/disco/biblioteca-nueva"
export WORKSPACE_ROOT="/ruta/disco/biblioteca-nueva/workspace"
export IMPORT_ROOT="/ruta/disco/biblioteca-nueva/imports"
pnpm dev
```

La recuperación muestra el identificador nuevo del proyecto de apertura. Para repetir la copia desde esa biblioteca usa el identificador nuevo, las mismas variables y una ruta de destino nueva.

## Approved story format

A version 1 `heirloom-story` pins an ordered list of verified project revisions, movie identifiers, hashes, titles and credits. The top-level `SHA256SUMS` binds the guide, playlist, story and nested indexes. Verify each project as well. The playlist uses only generated relative paths to the approved MP4s. The title and credit are owner-supplied descriptions. Checksums detect changes against a trusted copy of the index. They do not authenticate an author or grant permission to share a recording.

Recovery checks the entire selection, stages independent projects, then registers the library and approved sequence in one database transaction. Existing projects keep their identifiers. The journal protects published files from cleanup if the process dies at the database boundary. When ownership or commit state cannot be proven, a retry can leave staged files on disk. Keep the verified backup, avoid removing files manually from active libraries and use a fresh destination if necessary. See the [two-film exercise](validation/chapters.md).

## Format and recovery decisions

One local project is the unit of export. Version 1 is a directory of ordinary files. A SQLite read transaction captures the selected project and its revision rows. Completed revisions retain their cuts, frame ranges, locks, photo overlays, original-audio choices, beat grids, style, titles, credits, source checksums and verification receipts. The recorded project update time is carried as Unix milliseconds. Interrupted revisions pointing at another edit's output do not become approved versions.

| Item                          | Contents                                                                                                                                                                                                                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `project.json`                | Versioned UTF-8 manifest, 30 fps edit lists, searchable clip metadata, available source-analysis provenance, recording identities and approved history. Historical exports still in the application's playback history can survive as film-only entries when no matching edit snapshot exists. |
| `films/`                      | Independent H.264/AAC MP4 files. The receipt's SHA-256 identifies the actual bytes. Optional SRT and WebVTT sidecars belong to specific approved revisions.                                                                                                                                    |
| `media/`                      | Normalized full-resolution video masters or lossless still masters, proxies, thumbnails, source WAV tracks where available, and the exact music recordings. A source's catalog SHA-256 identifies its original bytes. Derived media have their own entries in `SHA256SUMS`.                    |
| `originals/`                  | Optional unchanged files from the project's import folders. A digest and media extension replace each original filename. Export requires every catalog source to match when including originals.                                                                                               |
| `RECUPERAR.txt`, `SHA256SUMS` | Spanish recovery instructions and a standard sorted SHA-256 list covering the manifest, instructions and all payload files.                                                                                                                                                                    |

### Protected shots

Each revision may include one [protected shot](director.md#proteger-una-toma) in `edl.keptMoment`. Its source hash, clip ID, half-open frame range and mic, music and photo choices survive transcript redaction. Recovery checks each interval against that revision's own catalog and cuts. No quotation, label or event interpretation accompanies it. The marker does not change the rendering or mix digest.

Older v1 copies without this field remain readable. If any archived revision contains protection, use a Studio reader that supports **Proteger esta toma**. Earlier strict v1 readers reject the added field even if the latest edit released protection. Independent MP4 playback is unaffected.

### Optional private notes

An ordinary export omits `notes`. Explicit opt-in adds a nonempty `notes` array inside the checksummed manifest. Old v1 copies remain readable. A reader predating this optional field can reject a copy with notes. Use a current reader for recovery. The [private JSON notebook](product/rediscovery.md) can also be kept separately.

Each entry uses the same strict date, attribution, exclusion and source-hash rules as the notebook. A source may appear once, with at most 230 entries. Export reads just the selected project’s row from the local notebook. It intersects those notes with the source hashes in all approved revision catalogs. Recovery checks that membership again. An unknown field, invalid date, duplicate or foreign hash rejects the whole index. Unconfirmed camera dates, profile settings, Home consent, dismissals and opened ideas never travel. A note’s own text can contain personal details.

Opening the backup panel requests only the eligible count and notebook revision. Selecting notes binds permission to that revision for one backup. A stale selection fails before writing. The offline reader has no dependency on a running Studio. Reading a missing notebook or recovering an archive without notes leaves `private-years.sqlite` absent in a new workspace.

### Installation and verification

In Studio, restore assigns a fresh project ID and a separate import folder, recalculates each catalog reference, verifies the payload and uses an insert-only transaction for projects, runs and revisions. The owner never supplies a filesystem path through the browser. Only immediate folders of the configured private directory are offered. No cloud consent or viewing permission travels with a recovery. Old revisions continue to be downloadable even when the current history uses a different limit. Historical subtitle files use both revision and output identity. A recovery without originals explicitly retains its editing masters and refuses reimport.

If a copy contains notes, registration attaches the owner-only notebook to the same SQLite connection and inserts a fresh private row under the recovered project ID. Failed registration rolls back both inserts. No note text enters worker manifests, catalog metadata or job history. SQLite does not guarantee atomic commits across multiple database files in a power loss when the primary database uses WAL. Keep the verified archive for recovery.

The CLI reserves a new destination and stages the recovery in a private sibling directory. It verifies each selected payload against the checksum list as it copies, then populates a fresh application database and rebuilds its normal project views. Once complete it publishes the directory with a single rename. It never accepts a manifest path as a destination. An existing directory, a missing dependency, a modified film or music file, a short master, or insufficient disk space prevents a successful export or restore. Manifest and checksum indexes are limited to 128 MiB and 32 MiB. The worker’s project filesystem requires hard-link support. All archive payloads are independent files.

The worker binds new movie identities to the measured output digest in addition to the render plan and backend. Legacy IDs continue to load. An encoder producing different bytes for the same plan cannot replace old cuts. Rebuilt cache entries must still pass the ordinary fingerprint and decode checks.

The restored project opens in manual mode with FFmpeg. Provider consent, account information, credentials, command receipts, failed attempts, pending proposals, transient QA stills, caches and unrelated projects are outside the format. Historical provenance about Google Photos survives. Uncertain provenance remains unknown in the manifest and gets the conservative import-folder marker on recovery. When transcripts are omitted, the archive uses neutral labels, removes transcript wording and preserves only speech intervals to prevent automatic unmuting. Filename-derived and path-like labels are also removed when the owner selects transcripts. Credit text, authored titles, descriptions and approved output bytes retain their personal content. A copied original retains embedded metadata such as EXIF. The archive is plaintext.

Local re-editing uses the normalized masters even if all originals have been disconnected. Re-indexing or re-importing needs original media. Imported music is restored by content hash. A built-in score keeps its selection ID and pinned recording, so the existing worker can regenerate it for a new duration. The application's history picker still applies its ordinary catalog and duration compatibility checks. Every archived revision's assembly and independent film remain in the folder.

Version 1 requires a matching technical verification receipt on each archived movie, including playback history. Older libraries containing receipt-less exports can keep their independent MP4s and their existing full-workspace backups.

The checksum list detects damage or incomplete copies. Anyone able to replace an entire archive can produce a new checksum list. Store a separate copy of the list on trusted media when provenance matters. Unlisted adjacent files are ignored during recovery. Keep independent verified copies before retiring a disk.

## Executable recovery contract

Run `pnpm exec vitest run tests/archive.test.ts --maxWorkers=1` with local FFmpeg and FFprobe. The test builds a short mixed photo/video project with synthetic calibration tones and a controlled transcript. It publishes two revisions, disconnects the source library, decodes both exported films, checks captions and private-data exclusions, restores into a new library, disconnects the recovered originals, and accepts and renders a previous edit through the normal worker. It exports and verifies the resulting third revision. Negative cases cover changed bytes, a valid but too-short master, missing files or originals, an incomplete checksum list, a symlink, a pre-existing destination and insufficient space.

The notebook scenarios include an unrelated project using the same source bytes, a removed original, a stale selection, malformed but rechecksummed notes, an interrupted registration, an offline round trip and a second export. Run `pnpm exec playwright test tests/archive-notes.spec.ts` to check opt-in and private recovery at desktop and phone widths with fictional notes and generated clips.

A local Chromium check with two fictional notes verified that closing the backup panel cleared consent. The owner enabled Home in the original project. After recovery the two notes supported a private preview, with Home disabled on the new project. The 375-pixel screens showed the plaintext warning and note count without labels or evidence.

Set `HEIRLOOM_ARCHIVE_PROOF` to a new directory path when running the contract to retain the two approved revisions and the restored third revision as portable archives. The contract covers the local Linux synthetic workflow. Physical disks, macOS recovery, long-term media degradation, actual family collections, multi-household attribution and subjective creative quality require separate evidence.

In the controlled Linux run, both published cuts decoded to 60 frames of 1920 × 1080 H.264 video with stereo AAC. Enabling the calibration tone from one source changed the film checksum from `7cc57c10f1dc…` to `ceca14a89402…`. The restored worker rendered the first approved edit as revision 3 and reproduced its full SHA-256. The two-revision archive contained 21 files (4.41 MB), including both source originals and two caption sidecars. These are observations from one encoding environment.
