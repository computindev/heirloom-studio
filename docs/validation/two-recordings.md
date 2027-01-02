# Let two recordings speak for themselves

H120 · STORY-004 and STORY-010 · IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

Someone remembers two occasions when the same words were spoken. They want to see those two moments together, without implying that one person answered the other. A timed transcript is a starting point. Only two fragments marked by the owner can become this film.

## Watch and keep a pair

1. Follow [listening across years](hear-the-years.md) to confirm one year and mark one excerpt on each of two different recordings. A mark can span up to 30 seconds. Select the words carefully. Play the two originals separately and check their surroundings.
2. In **Buscar recuerdos en mis proyectos**, authorize the cross-year phrase search and enter the shared phrase. Choose **Ver juntos** under **Dos grabaciones, dos años**. With more than two eligible years, choose the first and second year in chronological order. No playback starts automatically.
3. Play through the two excerpts. The 45-frame silent card reads **Otro año** and **Otra grabación**. It gives the first speaker a distinct ending. The player shows the confirmed years beside the picture. The file includes neither year notes nor the text you entered. Any words, faces and dates already in the picture or sound remain there.
4. After a partial viewing choose **Volver a ver desde el principio**. The Studio download action appears after the player reports full coverage. **Descargar estos fragmentos · MP4** rechecks the pair and offers the very bytes you reviewed. You can also close the film without downloading. Preparing this preview supplies the video to the local browser. The playback check helps a viewer review the material. Browser controls cannot enforce secrecy or recall a delivered copy.

## Keep the reviewed pair on this Mac

H133 · IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

1. Watch the entire preview and choose **Guardar estos fragmentos en este Mac**. The copy includes speech from both excerpts, including any names or dates already audible or visible in the recordings.
2. Close Finder or restart Studio. Open **Mis proyectos → Películas privadas en este Mac** and choose **Ver película privada** beside the numbered copy. Press play. The shelf displays the copy number and duration. Opening the shelf requires neither the remembered phrase nor permission to search the notebook again.
3. Choose **Quitar copia**. **Conservar copia** cancels the removal. **Sí, quitar esta copia** removes this saved film from Studio. Later changes to the marks have no effect on a copy already kept. Removing a saved film preserves the sources and notebook. Browser previews, independent downloads and system backups can outlive removal from Studio.

The keep action accepts a server-issued preview receipt. Studio retains up to two rendered MP4s in memory for up to 30 minutes. A restart or a newer preview can retire a receipt sooner. Use **Reintentar película** and watch again when a receipt expires. Studio verifies the source editing files and the current marks again, reserves write access to the catalog and notebook for the final check and commits the checked bytes to an owner-only local shelf. The shelf stores the film, frame count, digest, random ID and copy number. Multiple approvals of the same bytes return the same existing copy.

The private shelf lives in `private-pairs.sqlite` under Studio's workspace. Listing films reads just their display fields. Each playback checks the stored film digest. Studio project archives and the TV export catalog omit this shelf. A separate [temporary permission](#show-one-saved-pair-on-one-tv) lets a single paired TV play one saved film. Removing a film enables SQLite's secure deletion for its row. SQLite can retain allocated space for reuse. No third party receives a copy through these actions.

### Return after a restart

A fresh copy of the [restored projects](carry-words.md) supplied both NASA speech excerpts. In a 320 px window I prepared the film from the two marks, played to the end and confirmed **Guardar estos fragmentos en este Mac**. I then shut Studio down and started a new server process. With Finder closed at 1280 px, the saved copy appeared with a number and duration. **Ver película privada** opened a paused player in 67 ms on this machine. It played with sound to the end in 8.867 s with one reported dropped frame. Full SHA-256 matched the earlier H120 download and both reviewed MP4s. All 19 checked media and notebook files stayed identical. No external request and no search term in any observed URL.

A replay exposed two overlapping voices. Returning to the original preview now pauses the copy, and switching back does the reverse. In the second run the saved player stopped at 0.293 s while the preview continued through 0.331 s. The first full pass through this preview reported zero dropped frames.

In two local owner tabs I cancelled the first removal. Confirming on the second attempt while the other player was active stopped and detached it within 54 ms. The shelf stayed empty on reload. Open pages on the same origin announce only that a change occurred. A visible open player also rechecks its list every 2.2 s. The check cannot recall bytes a browser has received. The same footage can be kept again under a new number after fresh review.

A separate test suspended a duplicate save at the free-space check, then removed the film in another Node process. Previously the late save recreated the film. Each real removal now rotates a single token in the same transaction. Final validation checks it while holding the write lock. All older pending save receipts expire together, including those for unrelated previews. This avoids recording a history of deleted films. Both late attempts returned 410. A new review and save succeeded with a different ID. The control is for the local Studio owner. The playback check is browser guidance, and no assistant receives a new permission through this action.

### Reproduce the acceptance check

```sh
pnpm exec vitest run tests/two-recordings.test.ts tests/years.test.ts tests/finder.test.ts --maxWorkers=1
pnpm exec playwright test tests/finder.spec.ts -g "dos grabaciones marcadas" --workers=1
pnpm typecheck
```

The generated fixture tests every selected picture and both tones across the silent card. A fresh process opens the kept bytes by copy ID and compares the digest with the preview. Concurrent keeps create one copy. Changing a WAV after validation but before commit rolls the operation back. Withdrawal, expiration, unknown receipts and attempts to supply replacement bytes fail. A deliberately damaged stored film fails playback and can still be removed.

Chromium at 320 CSS pixels withholds the keep action after a seek, then plays from the beginning and keeps the film. After mark withdrawal and a reload, the shelf supplies the exact reviewed MP4. The browser plays it to the end and exercises both removal choices. The two [NASA recordings and source intervals](hear-the-years.md#two-radio-recordings) can be used for the same local workflow.

## Show one saved pair on one TV

H134 · IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · EMULATOR_VERIFIED · HUMAN_VALIDATION_PENDING

The owner wants to play a saved pair on a family screen without granting access to the notebook, either original or the other saved films. Keeping a film, opening the manager and pairing a screen must each leave the TV empty. Only explicit approval for a named TV allows playback.

1. In **Mis proyectos → Películas privadas en este Mac**, play the saved film and note its copy number. Open **Ver en una TV**. If needed, choose **Activar Heirloom TV**, then **Gestionar pantallas**. Keep the Mac awake and the TV service running.
2. Choose or pair a regular family screen with a distinct name. Check the six digits on the TV before pairing. Choose the numbered copy under **Dos grabaciones**. Check **Título visible en esta TV**. The default is **Dos grabaciones**. You can choose a title the recipients may see. If the same name already appears, give this film its own title. Check both the number and the destination on **Mostrar Copia N en [pantalla] hasta 24 horas**. Switching screens clears the choice and the proposed title.
3. On that TV, if another film is selected, choose this one from the shelf first. Press OK on **Ver juntos**. Go back and choose **Continuar**. Expect a neutral cover and the approved title. The MP4 still contains both voices and everything visible in the two excerpts. The TV receives no private copy number, search, notes, chapters, captions or replay shortcut. A second TV must stay empty even if it requests the same movie URL.
4. In the manager, choose **Retirar** while the film plays. Playback stops and the TV loses its position. Studio keeps the saved copy. To change screens, withdraw the old permission and make a fresh choice. Deleting the saved film in Studio also ends access. A later save of the same bytes starts private.

The service stores a reference to the saved copy and a new random playback ID in its existing permission database. It creates no second MP4. A single-use manager choice binds the copy ID, number, frame count and SHA-256. At approval and on each movie request, including HEAD and Range, the host reads and checks the bounded film from the shelf. Session polls check the pin and recheck the bytes after a shelf change. Missing or damaged storage can end the permission. A short SQLite lock while saving a long film used to remove other grants permanently. Access is now refused while the read is busy. A still-valid approval and the last saved position return when the shelf can be verified again. Withdrawing during that lock remains final. The service checks active streams every second. A connected TV also needs a refresh to clear buffered playback.

The earlier of 24 hours and the screen's expiry ends the grant. This action is unavailable for guests, permanent handoffs, receiving households and the relay. Anyone with access to the paired browser can watch while approved. Withdrawing access cannot recover bytes already delivered, recorded or saved elsewhere.

### Two receivers and an actual restored film

On 2 January, the second copy from the restart check above was still in the library. I started the TV service from Studio, paired two new browser profiles and deliberately named this screening **¿Me oyes?**. The 390 px manager showed the selected room and copy. The 1920 × 1080 screen showed the approved name and a neutral cover 1.796 s after approval. The 1280 × 720 screen stayed empty. A request for a byte range on that second screen returned 404. The selected screen returned the expected bytes 80 through 511 with HTTP 206. Its complete 235,321-byte download matched both the owner preview and the recovered copy.

- From OK to the first measured progress took 183 ms. I left during the first excerpt and reloaded the receiver. **Continuar** reopened at frame 65, exactly the acknowledged point (2.1667 s).
- The three observations at 2.114 s, 5.240 s and 6.591 s showed Apollo 11, the silent break and Apollo 13 respectively, with sound enabled and zero reported dropped frames at those instants. I decoded and listened to the delivered copy. The break still separates two different events. Finishing offered a replay without starting it.
- During replay, **Retirar** returned the first TV to the waiting screen within 808 ms. The old URL failed even after granting fresh access. The second run started at the beginning. Removing the saved copy in Studio cleared the active TV in 1.853 s. The second receiver still had no film. Both pairings were explicitly removed. No MP4 was written under the TV directory and the 19 source, notebook and media checks still matched.

These are loopback browser measurements. A TV only receives the title the owner authorizes and information needed for playback. Its film may contain identifying speech or visual information. The radio recordings already show their mission and date in the picture. No title, MP4 or voice from this check was made public.

### Verify the TV permission

```sh
pnpm exec vitest run tests/tv-pair.test.ts tests/tv.test.ts tests/tv-copy.test.ts tests/tv-voice-replay.test.ts tests/two-recordings.test.ts --maxWorkers=1
pnpm exec playwright test --config tests/tv.config.ts tv.spec.ts -g "kept pair" --workers=1
pnpm typecheck
```

The controlled browser check uses an isolated temporary Studio library, a 12-second synthetic video with tone and two Chromium profiles on loopback. It checks the owner's choice at 390 CSS pixels, compares the full movie digest, decodes the film and resumes it. Withdrawal rejects the old movie URL and delayed approval. A new approval followed by deletion clears the playing TV. Separate tests exercise restart, time limits, duplicate screen names, changes to the saved bytes and metadata, unavailable storage and interruption of stalled requests. Physical TVs and household feedback remain untested.

## Integrity and withdrawal

The server repeats the permitted search and requires two matching owner selections from distinct originals in increasing years. A newer transcript-only hit in one year used to hide an eligible marked recording. Finder now prefers the eligible mark. An older library that has no digest for the editing files allows separate listening. Making the pair requires a verified editing copy.

The processor checks the editing files against the saved digests, uses the exact ranges from the normalized picture and audio and checks for changes before returning the preview. The two tracks have no crossfade, music, inferred relationship or new name. Two portrait projects use 720 × 1280. The other combinations fit within 1280 × 720, with padding. Withdrawing a selection before a fresh request prevents a new preparation or download through Studio. A browser can still hold a previously authorized preview. The private search, year notes and authorizations are local. Preparing the film does not add an edit or grant access to a TV.

## Real speech in two different years

The [NASA source records and input digests](hear-the-years.md) document two different missions and crews. Each input pairs a public-domain NASA radio recording with a date card made for the test. The word “Houston” connects the two. A transcription had missed the first occurrence. These recordings exercise repeated words. They supply no evidence about relatives or the identity of a returning speaker. Credit NASA for both recordings. No endorsement is implied.

| Picture and sound | Source, 30 fps | Film, 30 fps | Mono correlation at 48 kHz | Worst frame mean absolute luma difference |
| --- | ---: | ---: | ---: | ---: |
| Apollo 11, 20 July 1969 | [15, 161) | [0, 146) | 0.999945 | 0.202 |
| Added separator | — | [146, 191) | intentional silence | — |
| Apollo 13, 14 April 1970 | [134, 209) | [191, 266) | 0.999827 | 0.569 |

All endpoints exclude the final frame. The luma comparison decodes both sources and the result to 176 × 99 gray pixels. The 266-frame H.264 result is 8.867 seconds at 1280 × 720 with stereo AAC, 425,600 timeline samples per channel. SHA-256 of the reviewed MP4 was `c2705c78395ebedce303c6a17341412240453700898572829e2dfcbe6686bd37`. A separate Spanish WebVTT is an editorial aid for this rehearsal. The product omits notebook text.

Chromium played to the end at normal speed with two reported dropped frames. The result fit at 320, 390 and 1280 px. With the film prepared in one profile I withdrew a mark in another. A fresh search no longer returned the pair, the old download request returned 409, and re-marking the excerpt restored the comparison. Browser traffic stayed local. The separate automated journey also exercised seeking to the end, replay and equality of the preview and download. A portrait exercise used a six-frame excerpt and another ending exactly on the original's last frame.

The interruption between recordings was helpful to my ear. Ending one radio call cleanly makes the change of voice easier to follow. The date cards do not test whether faces stay legible in a moving family scene. Family reactions, physical phones, Safari and Firefox remain untested.

```sh
pnpm exec vitest run tests/two-recordings.test.ts tests/finder.test.ts --maxWorkers=1
pnpm exec playwright test tests/finder.spec.ts --workers=1
pnpm typecheck
```

## Other projects finishing during review

CI reported HTTP 409 during the first preview with two workers. Running the case alone succeeded. Inserting a new catalog with distinct sources and no notes after the owner saw both years reproduced the same failure in isolation. Moving an unrelated project in the recent list also changed both review IDs. These are reproducible failure modes. The runner did not record the other worker's exact database write.

The server still follows the same bounded search. It includes every scanned notebook with its contents, revision and scanned clip state. It counts original identities before checking eligibility across the entire scanned set, including unmarked copies. It sorts the project fingerprints and records which notebook sources have duplicates. An ordinary export changing only the recent order therefore leaves the review valid. A duplicate with no notes still blocks the other partner, as does a same-revision withdrawal in the other profile. A change to the notebook, the dated candidates that fit within 48 projects and 4,000 clips, or which result wins a year can still require another lookup. This conservatively includes changes to other notes in the scanned library.

The regression runs the two recordings and first-film journeys together under FFmpeg 6.1. A separate server test reordered a third album while the first source was being read, checked both IDs, then added a duplicate and rejected playback and download. I also introduced a copy of a real five-clip Yellowstone catalog between finding both radio calls and requesting the film. I moved the catalog in the list during review. The MP4 matched the NASA trial byte for byte, playback finished at 8.867 s with three reported frame drops, and withdrawing the second mark in another browser still returned 409. No outside request occurred.

```sh
pnpm exec playwright test tests/finder.spec.ts tests/first-film.spec.ts --workers=2
```

## Multiple players on one page

The preview and the private shelf must never play over each other. An initial fix watched the entire document. The combined browser run revealed the side effect. When a separate montage monitor was mounted alongside Home, the music and the picture paused each other. Three music scenarios failed and a further quiet return stalled. The library now coordinates only its own descendants. On FFmpeg 6.1 I repeated the shelf, both photo transitions, the marked music passage and both quiet return checks in one browser suite. All six passed, including stopping a saved film when another owner tab removes it.
