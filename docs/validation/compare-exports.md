# Which beginning would you keep?

1 January 2027 · H81 · IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · HUMAN_VALIDATION_PENDING

## The decision

Take the 180-second film. The same recorded conversation follows a close smile or a wider view of the gathering. With the smile I recognize a person first. With the crowd I understand where they are. In the 42-second follow-up I prefer the aerial view over the strongly lit cloud. It leaves the approach to the water for later. These judgments belong to an editor looking at licensed demonstration material. The family's preference is unknown.

In **Vista previa**, choose the other export. A is the current published file. B is the one selected in history. Use the two buttons or focus the comparison controls and press A or B. The same elapsed time can show different events after a reorder. **Inicio** pauses and resets both. With a short film, Studio refuses to jump past the end. **Ocultar controles** pauses the picture and leaves both comparisons available. **Mostrar controles** brings back the browser player.

Download the displayed film. This keeps the edit, older files, unsaved captions, TV grants and shared chapter selections intact. Changing the story that someone else sees is a separate owner decision. A native control and a paused TV transport can still cover parts of the frame outside this inspection mode.

## Evidence that changed the design

- Starting with two separate video elements, the older file had its own clock. Comparing a word or expression meant finding it twice. Independent media handoff avoids running both decoders continuously. The source stops before resuming the destination. A blocked play request asks the viewer to press Play.
- The initial phone trial showed the version 5 link nearest the player while version 7 was selected. The title was under the browser transport. The revised view showed the whole smile at 320 px and a single MP4 action for the film in view, directly below it. A switch between different renders of the same revision retains a distinct filename.
- Closing B at 0.8 seconds first returned to A at zero. A failure at 1.2 seconds initially did the same. Both cases now return paused with the listening settings. Missing files have separate retries. Unavailable controls cannot seek hidden media. Historical dialogue stays readable while the video loads. A new publication stops the old playback and clears the selection even when the bytes are the same.

## Trial with actual publications

Use the [mixed-media collection](distinct-album.md), [alternate cut](other-cut.md) and [title changes](read-the-title.md). Compare version 7 against 5, without routing any HTTP requests outside loopback. The separate offline comparison starts with the earlier photo. Use the revision and opening image to identify each file.

| Film and viewport width | Matched paused frame numbers, starting at zero | Earlier picture first differs at the tested points | Download checks |
| --- | --- | --- | --- |
| W · 320 and 1,344 px | 42, 192, 2,772, 3,003 | Close smile vs gathering at 1.4 s. Their positions reverse at 92.4 s. | Four MP4 files matched |
| X · 390 and 1,344 px | 42, 192, 972, 1,194 | Backlight vs aerial at 1.4 s. Their positions reverse at 32.4 s. | Four MP4 files matched |

In each viewport, decode each paused frame on a local canvas at 80 × 45. The mean absolute differences in the RGB channels at the two changed points were 71.67 and 73.21 in W, 45.78 and 46.12 in X on a 0–255 scale. The other four samples measured 0 to 0.33. At each point switch back. The timestamp must return to the original frame. Download both files in each viewport and check SHA-256 against the respective publication.

During playback make 20 more switches per viewport from 0.9 seconds, unmuted at volume 0.65. Check all media elements at each first presented frame. All 80 handoffs had exactly one running player with those settings. The difference between the old elapsed time and the destination's first reported media timestamp was at most 32.9 ms. Time from the click to the browser's first video frame callback measured 51 ms at the median, 83 ms at the 95th percentile and 150 ms maximum. These observations describe this browser on this host. Switching decoders can introduce an audible gap. The [continuous offline trial](read-the-title.md#continuous-offline-viewing) used one audio stream throughout.

The owner evidence file `Heirloom-Comparar.html` contains screenshots and file identities. No media, viewer telemetry or personal descriptions ship in the code.

## Repeatable regressions

```sh
pnpm exec playwright test tests/compare-exports.spec.ts tests/owner-captions.spec.ts tests/captions.spec.ts tests/chapters.spec.ts tests/local.spec.ts --workers=1
```

The synthetic player puts a bright square on frame 37 alone. Inspecting its pixels catches a stale picture even if the time is correct. Other checks cover a live changed file at the same revision, a reused file at a new revision, a server holding metadata, a broken player and two different durations. A real television, mobile Safari, assistive technology and an unassisted family still need direct trials.
