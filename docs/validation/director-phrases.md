# Three director requests

Select a shot in the local Director and send the instruction. The Director shows a proposal for comparison and undo. The saved edit changes only after review and acceptance.

| English                                                  | Español                                                       | Proposed change                                                                                                                                                                                            |
| -------------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| “Let this scene breathe.”                                | «Deja respirar esta escena.»                                  | Adds available source frames after the selected shot within the existing source, cue and score limits.                                                                                                     |
| “Keep the original voice while showing the photographs.” | «Conserva la voz original mientras muestras las fotografías.» | Places one still from the album over part of the selected recording. A complete, already-audible voice cue must overlap the picture. Source timing, the microphone, music pauses, and gain stay as edited. |
| “Give me a completely different interpretation.”         | «Dame una interpretación completamente diferente.»            | Starts and ends on different shots from the current edit. Keeps whole source passages together and preserves the picture overlays, shot mix settings, protected source ranges and total running time.      |

The still is chosen using album order. Review its relationship to the moment in **Comparar cortes y sonido**. A protected selection, a withheld recording or a marked gesture or laugh can make the selected shot ineligible. A local voice interval can qualify without a written transcript. The photo must overlap measured speech, and the Director refuses a timing edit that would move an existing photo off that speech. General photo requests can choose another shot when the focused one is protected. Agents need the existing `--transcripts` permission for that voice-dependent request. An alternate order can be prepared without access to semantic labels or transcripts because it operates on the current draft and cut boundaries.

The alternate order puts the split as close as possible to the middle of the current cut within safe source boundaries. If a rotation would reverse a source’s audible ranges, it can move two independent passages to the edges instead. Send a new order and a later shot-specific adjustment in separate turns so the shot number refers to the cut on screen. A cut consisting of one continuous passage cannot produce this variation. A new order changes when recordings are heard against the score, and the act transitions can move. Compare the opening and closing before accepting it.

## Local checks on restored park edits

Project E and its protected successor F both start at 36 shots and 5,400 frames. These checks read the restored project metadata and ran the normal local planner, proposal validator and preview comparison logic. No media export or external provider call was needed.

| Check                         | E and F                                                                                                                                                                                                                                                                |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Breathe, shot 3               | Added 24 frames, or 0.8 seconds. Comparison starts at movie frame 362.                                                                                                                                                                                                 |
| Voice and photograph, shot 25 | Added one still from frame 3,184 up to frame 3,292 exclusive. That is 108 frames, or 3.6 seconds. The source range and mix settings matched the saved shot. The picture comparison shows the source video before and after the insert.                                 |
| Voice and photograph, shot 3  | Reported that the focused shot was ineligible.                                                                                                                                                                                                                         |
| Different interpretation      | Opened on saved shot 22 and closed with saved shot 21. Preserved all 36 source windows, the existing photo overlay, the mix settings and the 5,400-frame duration. F’s protected selection moved from shot 2 to shot 17 with its source range, photo and sound intact. |

A second alternate-order check started with a staged still, title and 6 dB of per-shot attenuation. All three decisions survived. Both language versions produced equivalent proposals and the saved metadata matched its original state after the checks. MCP tests verify permission checks and proposal preparation without writes. The unit tests also cover a muted, protected or withheld voice and the refusal to split a single continuous passage.

## From an approved film to two exports

**User story.** An editor wants to remember the people waiting as much as the attraction itself. Keep a conversation audible while showing a photo of other visitors. Let the recording linger, look at a different reading, ask the length and undo only the last change. Reopen the proposal, approve it and verify the file with the editor closed.

Start with [the quieter crowd](recording-level.md), revision 6, 36 shots and 5,400 frames. Focus shot 25, which uses NPS/Neal Herbert’s *Crowd waiting for Old Faithful*. In the browser send the three requests above in this order: voice over a photograph, room at the end, new interpretation. Ask «¿Cuánto dura?» and undo the order change. Compare frames 3,239 and 3,352 before approval. The former switches from camera to still and the latter from the next scene back to the crowd. The 53 catalogue entries kept their original IDs and hashes. The score, 18 dB of ducking, pause under the exchange and previous level adjustment remained in place. An alternate pass started from the newly approved version with the third request alone.

| 30 fps, 1080p, local FFmpeg | First trial K | Revised hold M | New order N |
| --- | ---: | ---: | ---: |
| Added frames | 24 | 9 | 9 |
| Frames in film | 5,424 | 5,409 | 5,409 |
| Crowd shot number | 25 | 25 | 4 |
| Still, start inclusive to end exclusive | 3,190–3,310 | 3,186–3,299 | 503–616 |
| LUFS / dBTP after encoding | −14.91 / −1.35 | −14.91 / −1.38 | −14.98 / −1.51 |
| Correlation of the original 217 frames of audio with J | 0.997987 | 0.998560 | 0.992825 |
| Level change in this window, dB | −0.679 | −1.122 | +0.786 |
| Offline Chromium, dropped / counted | 23 / 5,420 | 60 / 5,405 | 13 / 5,405 |
| SHA-256 prefix | `9bedd8bc2cae` | `4ceb58fd810a` | `d7969cdce663` |

K and M were independent trials from J. The first trial caught the start of another voice. The indexed reply started later than what could be heard. An automatic hold now checks for nearby dialogue on both sides and sustained activity over three 100 ms windows. With that evidence it tries at most nine frames and asks the editor to listen. A specific frame request still uses the requested length or explains the limit. These signals can include wind and crowd noise. A quiet or unindexed reply may escape detection.

K also exposed a failed delivery. The existing MP4 stayed playable and the proposal survived. The first mix measured −15.17 LUFS and −1.87 dBTP. An absolute +0.37 dB change measured −14.81 and −0.91 after AAC, outside the peak limit. The browser retry with the bounded adjustment used +0.27 dB from the same PCM. It passed without lowering the standard. A separate narrow range with −15.14 LUFS and −1.32 dBTP admitted a midpoint attempt of +0.23 dB. Never infer a pass from arithmetic alone.

**Inspection.** All three proposals matched their exported edit lists. Each inspection decoded the file, compared 40 picture samples against the originals, examined 200 frames around all 39 picture joins and checked the audio before, during and after the insert. The measured lag over the original speech was zero samples at 48 kHz. The score and processing respond to timing, so the final waveforms can differ. All three films played at normal speed with sound through the end in offline Chromium, with no network requests. Display drops under load remain visible in the table. The separate review excerpt repeats seconds 102–116 of J, K and M. Its labels, conversion to 720p and 12.5 ms audio fades at the excerpt edges are confined to the comparison.

**Editorial assessment.** M is the preferred cut in this trial. A laugh emerges from the waiting crowd and has room to fade. The return to a similar angle just before the winter photograph still feels repetitive. N starts with the view through a window, then laughter, and saves the ranger’s explanation until later. The night sky followed by daylight at 90.87 seconds feels like a second beginning. A separate visual assessment also preferred M’s quieter closing image. The repeated piano figure and its entrances after the crowd deserve another listening pass. The still is NPS/Jim Peaco’s photograph of visitors with Old Faithful Inn in the background, catalogue 35, taken separately. The association is thematic. It does not establish that the visible people made the sounds or shared a visit.

IMPLEMENTED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING. This is a creative judgment on licensed material. A family has yet to decide which pause feels right to them.
