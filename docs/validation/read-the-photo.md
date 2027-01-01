# Keep the words off the child's face

H105 · JTBD-02, JTBD-06 · [Museum story and sources](notebook-followup.md)

On the first small-screen playback, the lower caption crossed the sled. The family should be able to move a line while paused, read the picture, then continue with the same sound. An owner may still want a conventional WebVTT or SRT file for another player.

## Use it

In Studio preview or in an offline viewing copy containing a reviewed track, turn captions on. Press **Subtítulos arriba** to move them high in the picture. A check shows the current choice. Press again to return to the usual position. The viewing copy applies the choice to the next captioned chapter, including after turning captions off and on in the open player. No track or movie is rewritten. Reloading starts a new session. Paired TV has its [own caption control](screen-captions.md).

## Rehearsal

- Recovered both films from their chapter archive in a fresh workspace. Added Spanish descriptions locally and downloaded both caption formats. No text came with the original compact recovery.
- Compared both placements at 320, 390 and 1,100 CSS pixels in Studio and in the generated offline player. The first design left about eight pixels of text at the smallest size and put captions flush against the edge. After visual review the minimum in Studio became 15 px and raised lines use one line of inset. The 5.2 s frames show Irma behind the sled and Anni holding her at the pool. All three cues in each raised track reported line 1. The active cue and paused time stayed put. At all three widths there was no document overflow.
- Jumping to a caption starting between milliseconds could seek just before its WebVTT start. Immediately pausing then showed a playback error. The regression now seeks to the first whole millisecond inside the cue. An intentional pause can interrupt the pending play request without generating a false error. Real failures still offer the native control.
- Rebuilt a viewing copy with both tracks separately authorized. Played the extracted copy offline with sound. All six cues appeared, the two videos decoded 240 and 216 frames, and Chrome reported zero dropped frames in the final extracted ZIP run. The H.264 and AAC streams matched their respective masters. The owner’s backup and the family viewing copy have different contents and permissions.

Run `pnpm exec playwright test tests/owner-captions.spec.ts tests/chapters.spec.ts --workers=1`. The position control uses browser WebVTT layout. An external player, a TV or a device with its own subtitle preferences can place lines differently. No physical screen or family reading test was available.

