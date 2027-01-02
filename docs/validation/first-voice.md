# Listen before leaving the microphone out

H128 · 2 January 2027 · IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

A proposed story can omit the entire microphone when speech recognition leaves a gap. The owner should have enough evidence to decide whether to return to that recording. Keeping music alone can also be a valid decision.

1. Make a local story with voice protection on. Check the proposed story or its first saved export. When no original sound is used and Studio finds a gap, possible voice or phrase, open **Revisar el original en Clips**. The link identifies the story or published version, its run and revision. The notice omits the actual words. Unpublished alternative selections can stay open in their own tab.
2. Listen around the reported time. If a voice began well before a gap, try **Escuchar antes del salto**. These times refer to the source. A possible voice can be wind or the same person heard elsewhere. Evidence from a pictured clip takes priority. If only an unused recording has a lead, the notice identifies it as such.
3. A reserved passage needs a separate decision to play sound. Closing it clears the choice. Listening leaves the story, microphone, captions and sharing settings unchanged. Reopening Clips after a replacement requires a fresh link. A temporary proposal must not restart playback when discarded.

## A radio message that went missing

I replayed the public NASA Apollo 13 recording from [this source list](hear-the-years.md) with its plain listening slate. One local analysis of the first 18 s returned just “at it.” at [531,538), with an omission before it. The detector returned five spans. I heard a longer exchange, including “This is Houston, say again, please.” None of it was audible in the first 420-frame film. The piano plays over a slate for fourteen seconds. That is a poor introduction to this recording. I would keep the actual exchange and leave the music out.

The first implementation led directly to the last words. The most useful lead started more than eleven seconds earlier. A second listening option surfaced it. After a separate review I also tested an onset inside a long unbroken detection, a link from a replaced run, a stale link after export, a temporarily open proposal and a looping three-act preview. The continuous sequence now loops the whole picture.

| Press | Source frames at 30 fps | Listening result | Decoded comparison with the source WAV |
| --- | --- | --- | --- |
| First clip | [471,540) | End of the reply | 110,400 samples, zero shift, 0.999769 |
| Before the gap | [123,223) | The call from Houston | 160,000 samples, zero shift, 0.999203 |

The comparisons used mono at 48 kHz, trimming container padding at the requested end. In a 320 px browser I used the keyboard, returned to each trigger with Escape and checked both excerpts before and after the first export. Each MP4 had the same bytes both times. An initial capture counted three and five dropped frames. The final repeat counted zero and zero. I saw no media request for a moment before pressing play, no off-host request and no saved change after the listens. A second album already using original sound did not show the notice. [Carrying the words forward](carry-words.md) records a separate explicit re-edit and recovery.

```sh
pnpm exec vitest run tests/clip-search.test.ts tests/discovery.test.ts
pnpm exec playwright test tests/missing-voices.spec.ts tests/field-recording.spec.ts tests/hidden-voice.spec.ts --workers=1
```

The cue is intentionally narrow. It cannot find undetected voices, restore missing text, judge whether the voice belongs in a film or allow itself to publish anything. A first-time owner still has to return to Montaje to change the soundtrack.
