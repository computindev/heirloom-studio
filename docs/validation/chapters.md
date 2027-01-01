# The second visit to Yellowstone

A parent wants to add another film, give its author credit and return to the first screening years later. Approval must preserve the actual movies, even when one of the source projects changes. Recovery should work on a new machine without giving an old receiver fresh access.

## Try it locally

Use two approved, exported projects in a disposable library. An earlier published opening is useful for checking that the version is pinned. The complete [owner instructions](../portability.md#una-historia-en-capítulos) include the command-line alternative.

1. In the opening project use **Vista previa → Abrir capítulos**. Pick a version, title and credit for the opening. Pick the next project, title and credit. Use **Preparar vista previa**.
2. Review both films. Leave another tab at the same proposal. Dismiss the first. The old preview stream should be gone and the other tab should ask for a fresh review if it tries to approve.
3. Prepare a new proposal and approve. Download each chapter. Compare SHA-256 against the two particular exports chosen above. Switch **Versión de la historia** to **Película de apertura** and back. Play through the boundary. A denied autoplay request should leave an ordinary Play control.
4. Select the shorter playback again. **Guardar historia aprobada** still saves the full approved sequence. Move the whole folder to another private backup location. Disconnect the source catalog.
5. Use **Mis proyectos → Recuperar una copia → Recuperar como historia nueva → Ver historia recuperada** in an empty library. Check that both projects have new identifiers. Watch the story, compare titles, credits, order, hashes and duration. Check the library for any old paired screen or preview permission. The backup also plays with the included local M3U playlist or as individual MP4s.

## What happened in the licensed exercise

We recovered the [five-cut opening](rehearsal.md) from its owner copy. We then added a separate collection of six photographs and five video clips of the Lamar Valley. The 11 source files matched the public-domain US National Park Service records in the companion source manifest, items 54–64. Credits follow the original records. People and wildlife are shown across different dates. The edit does not establish a family connection or a single outing.

The local choices appeared 63.74 seconds into the browser exercise. We chose **Tal como llegó** over **Álbum en movimiento** to preserve the supplied sequence, with gentle transitions at the act boundaries and the local Walzer score **Nostalgia**. The second export took 79.51 seconds here. Six long stills account for the intentional holds.

| Approved film | Edition | Run time | SHA-256 |
| --- | --- | ---: | --- |
| La espera | Opening project, version 5 | 03:00 | `69a6f4d2a387ea76ea591e4271f05521a31fb8837623a2297bf59392f59ef461` |
| Al otro lado del río | New project, version 1 | 00:42 | `a14cc90dae842e8732762c1fa01e7bb3d6987fab89a2b3bcdb17fffe85a15ac1` |

Both downloads matched. The abandoned proposal URL returned 404. The second tab displayed “La historia cambió. Vuelve a revisarla.” Approval of the revised credits required a new review. The two projects kept their own cut histories. At the tested 390-pixel width the proposal did not require horizontal scrolling.

The 42-second export decoded to 1,260 H.264 pictures at 1920 × 1080 and 30 fps. AAC was stereo, 48 kHz, −14.13 LUFS integrated and −2.02 dBTP. No black frame or silence longer than 350 ms at −55 dBFS was detected. We compared a reduced luma image in each of 11 intervals with the source. The lowest correlation was 0.999587. We inspected the illustrated sequence, opening and ending, and every join. A separate unmuted browser played to the end in 42.14 seconds, reporting 56 dropped display frames of 1,256 under load.

The private 807 MiB story backup took 57.17 seconds including checks. We verified and restored it with the CLI, then independently from the owner interface into another library. The UI recovery took 4.89 seconds. The first full playback exposed duplicate React keys and a player below the initial viewport. After the fixes the player started at y=178 in a 1296 × 887 window. The recovered sequence played 180 and 42 seconds with sound at normal speed. It took 438 ms from the end of the first movie to the start of the second. Chromium reported 43/5,400 and 4/1,260 dropped display frames. There were no console errors or external requests. The shorter selection still exposed the original alone. A separately zipped owner copy passed extraction, file checks and `pnpm chapters verify`.

## Editorial assessment

The opening asks the viewer to wait for water to rise. The second chapter changes the reason to wait. After watching people look through a telescope, we finally see wolves at about 22 seconds. The return to a landscape at dusk gives that small discovery some space. The second distant wolf shot is hard to read at its original resolution. I would try a shorter reprise before adding any further movement to the photographs.

The valley recordings were effectively silent. The soundtrack is piano with no manufactured conversation, animal call or ambient layer. The spare motif works at the beginning and becomes predictable by the end. A future comparison should try a rest under the reveal. These are editorial observations from the experiment. Family preference, a physical television, long-term storage and actual power-loss recovery remain unverified.

## Executable checks

```sh
pnpm exec vitest run tests/chapters.test.ts tests/chapter-archive.test.ts tests/archive.test.ts --maxWorkers=1
pnpm exec playwright test tests/chapters.spec.ts tests/archive-notes.spec.ts tests/finder.spec.ts tests/captions.spec.ts --workers=1
```

The controlled scenarios cover a historical opening, stale decisions, approval during replacement, changed credits, interrupted approval, a broken last chapter, missing or changed files, ambiguous copies, simultaneous restores, a failed final database insert, a killed process on each side of registration and a stale database snapshot. They also check that a subsequent cleanup cannot remove another project's soundtrack or an independently changed file. A crash between protecting staged files and committing their records can leave an unregistered copy on disk. Keeping uncertain files avoids losing a published film. This exercise did not simulate a disk controller or power failure.
