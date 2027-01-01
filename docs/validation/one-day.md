# A photo story from one camera day

H88 addresses rediscovery and first-film creation (JTBD-01 and JTBD-02). On `e74ca74`, the private notebook could help confirm a camera date or connect events across years. The discovery screen offered no way to find one day inside a mixed folder and film only the pictures the owner recognized.

## Acceptance contract

One explicit local search should find days supported by at least two distinct current JPEGs. Each suggestion should identify its source photos and show the recorded camera times. A shared camera date is a reason to look closer. The owner decides which photos belong together. Closing the review, switching days or changing a checkbox must leave the project and its notes intact. Approval must use the exact reviewed sources and respect the current notebook and project revision.

The first executable contract failed at the missing day grouper. Its cases included shuffled inputs, tied clock readings, a lone date, and a dated original with a conflicting, approximate or excluded note.

## Try it in Studio

1. Start a local project with **Quiero elegir la historia** and choose **Descubrir historias**. Use **Buscar fotos de un mismo día**, or open **Fotos de un mismo día** in Clips.
2. Choose **Buscar días en mis fotos** to check the album on this computer. One search continues through bounded batches. Closing the section cancels outstanding work. The first suggestion is the date with the most eligible photos. The day menu includes the other qualifying dates.
3. Review the thumbnails, clip numbers and camera times. Uncheck an unrelated photo or close the search to discard the whole suggestion. A clock can be wrong, and a scan can carry the date of digitization.
4. Open **Probar con música** for a first film, or compare against the saved film for a later version. Changing the selected photos closes that preview. **Aprobar y exportar** authorizes the local render. Only the selected photo intervals and the project's soundtrack enter the film.

## Local evidence

- One Chromium import contained 234 JPEGs and a video, plus a separate synthetic wind track. The eight distinct photographs came from the repository's licensed demonstration set. We assigned fictional times to seven of them. Another 226 copies of the undated photograph exercised the scan boundary without inflating the number of distinct pictures. The worker indexed nine distinct media items. Two automatic scan requests found both dates.
- October 8 offered four photos. A fifth photo with an October 8 camera time had a notebook correction to October 3 and stayed out. October 9 offered two. Closing the search left the full project unchanged. The owner reopened it, removed the unrelated coastal town and previewed three landscape photos. Replacing one selected JPEG under its existing filename blocked approval. Restoring its exact bytes allowed export. The saved correction and its private source text remained at notebook revision 1.
- The film contained `n08.jpg`, `b44.jpg` and `h21.jpg` in that order, with 108 frames per photograph. Chromium played all 324 frames to the end with the player unmuted at volume 1. The H.264/AAC MP4 ran for 10.8 seconds at 1920 × 1080 and 30 fps. We compared all 324 decoded frames against all eight unique source photos at 32 × 18 RGB. Every frame matched its intended source. The highest mean absolute channel error was 1.85 on the 0–255 scale, rounded up. The smallest margin over the next-closest photograph was 39.48, rounded down.
- The browser recorded zero external requests. The private scan returned `Cache-Control: private, no-store`. Opening the discovery link made zero calls to that scan. Production approval rechecks the selected JPEG bytes, their capture tags, the notebook revision, the current project, the editing copies and the soundtrack before saving the reviewed edit.
- Desktop and 375-pixel phone screenshots show the town unchecked beside the three retained photos. The first desktop test exposed a duplicate React key and a wrapped clock label. The revised cards give the image its own row and keep the clock together. An all-silent test soundtrack failed Studio's existing mix verification. The playable proof uses deterministic, band-limited pink noise as a stand-in for wind. The AAC track measured −14.0 LUFS integrated and −3.6 dBTP.

The retained files on this machine are in `/workspace/scratch/hs-h88-proof/`. The film is `one-day.mp4`, its frame comparisons and playback readings are in `measurements.json`, `streams.json` records the media probe, and `frames.jpg` shows a decoded frame from each shot. `review.png` and `mobile.png` show the selection before export.

The focused run passed 39 camera-date, notebook and agent unit tests, one guarded film integration test, and all seven browser scenarios across the new day review, birthday review, cross-album permission and year-film suites.

## Scope and reproduction

Only `ExifIFD.DateTimeOriginal` in a matching indexed JPEG supplies evidence. The reader uses the camera's civil date and time. Equal times use the source fingerprint to break ties. Names, file timestamps, GPS, faces and video timestamps play no part. A compatible saved note can corroborate the clock, while an excluded, approximate or conflicting note disqualifies the picture. Searching never writes notes or enables Home or cross-album suggestions. Closing the review discards its private dates and selections.

The existing inventory limit is 4,096 directory entries. Each search request checks up to 230 JPEGs and 512 MiB. A file can supply evidence when it is at most 64 MiB and its capture tag fits in the first 256 KiB. Approval reads only the requested indexed pictures again. The project soundtrack and film-duration limits still apply. This exercise checks a fictional album and the measured output. Interpretation of the photographed occasion belongs to the family.

```sh
pnpm exec vitest run tests/year-capture.test.ts tests/years.test.ts tests/agent-tools.test.ts --maxWorkers=1
pnpm exec vitest run tests/year-film.test.ts --maxWorkers=1
pnpm exec playwright test tests/one-day.spec.ts tests/year-capture.spec.ts tests/album-traditions.spec.ts tests/year-film.spec.ts --workers=1
pnpm typecheck
```

The browser test writes its MP4, two screenshots and measurement report in its Playwright output directory.

### Checking the approval while Home refreshes

The main run after PR 82 timed out after a successful refusal of the changed original. The browser harness intercepted the very next server request, including unrelated library refreshes. I replayed a read between installing the handler and pressing approve. Both approval POSTs reached the server and the hold failed. Repeating the identical interference with the handler bound to the observed approval URL succeeded. The scan check also selects a request for this project. The permanent test still requires a real refusal, disabled controls while pending, preserved checkboxes and a verified export. The normal Chromium run passed the day, private years and notebook continuation together. This is a correction to the test, with no change to the approval service.
