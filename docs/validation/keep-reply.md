# Keep the reply

1 January 2027 · H111 · JTBD-01, JTBD-03 and JTBD-05

After listening to an omitted exchange on the opted-in Home card, the owner can choose **Probar en Montaje**. Montaje opens paused and shows the source interval, its duration, the insertion time, the preceding shot and the reason for that position. **Dejar el montaje como está** closes the offer. **Añadir al borrador** selects the new shot in the existing local editor. The owner can play it, undo it or choose **Guardar y exportar**.

## What travels between views

The handoff is an opaque playback selection held in memory for one navigation in the same tab. It carries no words. Reloading or opening the editor directly does not restore the offer. After explicit addition, the ordinary editor recovery point contains the draft's edit decisions.

The local owner endpoint rechecks the Home preference version, exclusion notes, current omitted passage, clip snapshot, completed revision and publication ledger. It hashes the movie on disk, then compares the current selection again and rechecks the file identity. Montaje makes this request when opening the offer and again on acceptance. A notebook change in another tab also triggers a refresh. Held recovery points, active edits, redo history and pending proposals take precedence.

## Where the shot goes

The added shot uses the full half-open source interval heard on Home, including its lead and tail, with the microphone on and the score muted. The insertion retains the three existing acts, shot ranges, photo covers, protected moment and finishing settings. For a source already in the film, the preferred position follows its nearest source take. For a new source, try the end of the middle act. Continue past technical splits, sections of the same exchange, adjacent photos and active title windows. If the chosen closing image needs to remain last, an earlier safe boundary may be used. The offer explains the position.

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
