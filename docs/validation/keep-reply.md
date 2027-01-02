# Keep the reply

1 January 2027 · H111 · JTBD-01, JTBD-03 and JTBD-05

After listening to an omitted exchange on the opted-in Home card, the owner can choose **Probar en Montaje**. Montaje opens paused and shows the source interval, its duration, the insertion time, the preceding shot and the reason for that position. **Dejar el montaje como está** closes the offer. **Añadir al borrador** selects the new shot in the existing local editor. The owner can play it, undo it or choose **Guardar y exportar**.

## What travels between views

The handoff is an opaque playback selection held in memory for one navigation in the same tab. It carries no words. Reloading or opening the editor directly does not restore the offer. After explicit addition, the ordinary editor recovery point contains the draft's edit decisions.

The local owner endpoint rechecks the Home preference version, exclusion notes, current omitted passage, clip snapshot, completed revision and publication ledger. It hashes the movie on disk, then compares the current selection again and rechecks the file identity. Montaje makes this request when opening the offer and again on acceptance. A notebook change in another tab also triggers a refresh. Held recovery points, active edits, redo history and pending proposals take precedence.

## Where the shot goes

The added shot uses the full half-open source interval heard on Home, including its lead and tail, with the microphone on and the score muted. The insertion retains the three existing acts, shot ranges, photo covers, protected moment and finishing settings. For a source already in the film, try nearby boundaries that keep the recording in source order first. If none is safe, the offer warns about a jump back. The owner can decline or rearrange the draft. For a new source, try the end of the middle act. Continue past technical splits, sections of the same exchange, adjacent photos and active title windows. If the chosen closing image needs to remain last, an earlier safe boundary may be used. The offer explains the position.

The editor's existing score limit applies to the entire new duration. A fixed recording with insufficient time, or a film with no suitable boundary, produces an explanation. The owner can close it without changing the film.

## Local evidence

The initial Chromium test played the missed exchange to its end, then failed because the Home action was absent. The completed journey uses three fictional question-and-answer pairs from FFmpeg 7.1.5 flite, three color fields, local speech detection and the project's existing Walzer selection. The first published film uses the third exchange, with 240 frames at 30 fps.

- The Home handoff opened the paused editor without putting the selection in the URL or browser history state. A same-length replacement of the synthetic movie between offer and acceptance invalidated the operation. Declining left the saved edit and local recovery point unchanged.
- Adding and undoing restored the original three shots. An existing recovery point with a different credit survived a new handoff byte for byte. Withdrawing the Home preference from another tab removed the pending editor action.
- In a subsequent silver edition, the owner added source frames `[513, 689)` after the three continuous takes and explicitly exported. The new shot starts at film frame 240. The resulting H.264 file had 416 frames, 1920 × 1080 picture and audio at −14.01 LUFS and −2.40 dBTP. Its added audio and the same source interval decoded to 70,400 mono samples at 12 kHz. Their correlation at zero lag was 0.99992. The original source and first published film retained their SHA-256 digests.
- The placement regression models a 5,400-frame, 39-shot Walzer edit. It keeps the protected photo-covered source take `[14, 193)` at shot 14 and inserts `[331, 462)` immediately after it. Removing that one addition recreates the prior sequence. A fixed track of 5,400 frames declines the change, while a 5,531-frame track accommodates it. Separate cases keep splits within a continuous recording or a single exchange together and withhold an edit that would displace the closing credit.

The color fields and synthetic voices establish placement, timing, sound and reversibility. A person still decides whether the detected audio is meaningful and whether this is the right place for it.

## Reproduce

```sh
pnpm typecheck
pnpm exec vitest run tests/finder.test.ts tests/unheard.test.ts tests/kept-moment.test.ts tests/discovery.test.ts tests/voice-timing.test.ts tests/recording-check.test.ts --maxWorkers=1
env -u WHISPER_PATH -u WHISPER_MODEL pnpm exec playwright test tests/which-exchange.spec.ts tests/proposal-review.spec.ts --workers=1
```

The browser trial used an isolated library and private test ports. [Placement and eligibility cases](../../tests/unheard.test.ts) · [Browser and export trial](../../tests/which-exchange.spec.ts)

## Titles and photo mixes after insertion

Four independent placement regressions failed against the first implementation. A new shot can touch the source time of the opening or closing picture, extending the title or credit into the reply. Placement now measures those cards on each candidate edit using the preview and export timing functions. In the opening case the original insertion at frame 55 would have carried the title through frame 100. The reply now starts at frame 100 after a different shot, with the title confined to the opening picture. In the closing case the credit would have started at frame 103 over a reply ending at frame 187. The earlier safe cut keeps the entire reply before the credit.

A third case protected the ambient recording that cues the final photographs. With a 100-frame photo, inserting before that recording preserves the quiet ending. With a 60-frame photo, the added duration would disable the chosen release at every available cut, so the editor explains that there is no suitable placement. The fourth case keeps both ambient recordings against a short scored photo bridge when that mix is enabled. These cases compile synthetic edits and exercise the same title, credit and mixing decisions used for export.

## Listening and background playback

Home enables **Probar en Montaje** after the excerpt's media clock advances by at least 0.15 seconds with sound enabled and the player volume above zero. Seeking, changing volume and starting playback reset the measurement. Unmuting an already playing excerpt works without replaying it. The browser can observe its own volume, mute state and media clock. It cannot measure the speaker's physical volume or establish what someone heard.

The ordinary Montaje preview pauses the source video and its score immediately when the document becomes hidden or the page receives `pagehide`. An unfinished score preparation loses its playback request. Returning to the page leaves playback paused until the owner presses play. Ordinary editing still uses source proxies and frame-driven cuts while the page is visible. The scoped comparison player retains its bounded media and end-of-passage behavior.

On the earlier implementation, Chromium reproduced three failures in the synthetic reply journey. Unmuting during playback never revealed the Home action. A page-hide event during score preparation left playback armed. A visibility change during the audible added shot left both media elements playing. The updated browser case drives the native mute and volume properties, holds the score worker request and inspects the media elements synchronously in the visibility handler's event turn. The headless run simulates lifecycle events. The four proposal-review cases separately exercise shared excerpts, score alignment and stalled playback.

## Restored project and final listening trial

I used the [230-source collection](distinct-album.md) and the [omitted moment](unheard.md). In two clean libraries I restored the third cut I, enabled Home for this film, listened, reviewed the proposed position, added the clip locally and undid it. The project row, published picture, listening proxy and microphone recording stayed unchanged through undo. I listened again before adding the shot and choosing **Guardar y exportar**. Restoring the project chose local FFmpeg 7.1.5 for the new export. The original three editions retain their own Bloodshot receipts.

- Both the initial implementation and the revised playback and placement code produced exactly the same fourth film J, *Ahí va*. SHA-256 `5720b60b737ce5ab08ec53341b7ae1cc075160cecc80c199121ef6e1b90a7371`. Removing shot 15 yields the same 39 trims and mixing decisions. The generated Ternura accompaniment adapts to 5,531 frames. The original I remains `5644226dcc56d9e7401ad1caba82c077776f37a68e9dc480f0436271c6db1f63`.
- J inserts the same clip’s source frames [331, 462) at movie frames [1842, 1973). Three mono checks of the delivered AAC against the 48 kHz source WAV at offsets of 25, 65 and 106 frames measured zero sample lag. Correlation ranged from 0.999982 to 0.999998. The preceding shot remained audible through its end. I heard the entire film. This short passage gives the long wait a reaction before the aerial photograph. The speaker’s relationship to other visitors is unknown. Skipping 138 source frames creates a visible jump in the steam. The new cut earns its length for me, though a family may prefer the shorter version.
- All 5,531 H.264 frames decoded, 1920 × 1080 at 30 fps. Stereo AAC measured −14.56 LUFS and −1.85 dBTP. Picture and sound start at zero and end within one millisecond. I inspected all 40 shots and the new boundaries. A 320-pixel scan found 24 static intervals over 350 ms at −60 dB, all in photographs. No black interval reached 80 ms at the 5% pixel threshold. No silence reached 250 ms below −55 dB.
- Two offline file playbacks at normal speed with sound reached 184.367 s without page errors or external requests. Chromium reported 59 and 72 dropped display frames respectively, including three and two during the paired shots. Captures were disabled on the second pass. These counters measure the test browser under shared CPU load. A physical screen check remains open.
- The standalone scene comparison played both clips in 48.8 s. The full-size offline room switched from I to J at 51 s into each movie. I observed ten distinct Spanish lines and sound descriptions. Captions could be turned off across versions. Layout checks at 320, 390, 800 and 1120 pixels showed no page overflow. The separate tracks are listening translations for this screening and stay outside the editable archive.
- The owner package `Ahi-va-Edicion.zip` has SHA-256 `386248a8d16ad789257891f5f26004066f38cb29954a1586244e5c7e2257d77e`. Its own player, four MP4s, transcripts for I and J in VTT, credits, edit and tests work offline. To reopen the edit, use `python3 Preparar.py J /path/to/Distintos-anos-Proyecto.zip /path/to/new-folder`. It verifies and reuses 1,181 identical files from the original kit. The 1,188-file compact archive index hashes to `8b3c9064624580053844af295cffff3e5054d479e62736c578d0852f3d0eabcf`. I ran the preparer, verified the archive, restored a separate library and compared every published movie against the package. All four matched. It retains the editing files and both generated scores and starts with Home suggestions off. Retain the original kit separately.

**REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING**. No private family library, paid model, external publication, television hardware or family session was used.
