# The bird lifting out of the grass

IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

A parent films one ordinary moment on a phone. Can they choose the sound that belongs to it before visiting the timeline?

One [12.43 s portrait phone recording](https://commons.wikimedia.org/wiki/File:LamarValley3-10Am140626.webm) by ערן, own work via Wikimedia Commons, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), supplies the entire picture. The catalogued title is *Bird in Lamar Valley*. The filename and published date disagree on the day. Use June 2026. The downloaded VP9 WebM has a 1080 × 1920 picture and stereo Opus at 48 kHz. Original SHA-256 `fadbd869e91eb608719471c37bdcae6e0d12c2a2dea875bb95e2cb3bf50beefa`. The derivatives trim the beginning to 11 seconds, re-encode picture and sound and either use the original recording or a locally composed score. The owner keeps the attribution and licence with each adaptation.

## What changed in the first film

The first import offered one sequence and described a continuous shot as three scenes. On a second import, the picker asked **¿Qué quieres escuchar?**. The default **Con música** kept the old framing and microphone choice. **Escuchar el ambiente** opened a bounded audition for the same passage. There was no preliminary request for that excerpt. The default picture preview uses the normal editing proxy with its microphone muted. The browser kept a portrait-sized picture across both choices. **Repetir toma** crossed both internal act boundaries. A short clip can now be heard to its end.

A real 390-pixel Chromium run selected the local Walzer *Ternura* score, portrait output and Bloodshot with its FFmpeg backend. The 320-pixel browser regression also checked keyboard navigation and horizontal fit. Each film has 330 H.264 frames at 30 fps and stereo AAC. The source digest survived each run.

| Edition | SHA-256 | LUFS | dBTP |
| --- | --- | ---: | ---: |
| Music only | `51dc443392d3199e52f1413c9a5f6ff3b769dfff1bfa49342eccb06e9c04bb57` | −14.74 | −2.01 |
| Microphone with old timing | `728cd399f6b2b3e719f279dcab0219371aec57fb87b6a7275aeaf6d9adab5003` | −14.75 | −1.56 |
| Microphone after correcting timing | `edbf93eb416727e7e6182989d49ebe2e089ccd2bbb2732ef35750ebb0db79b95` | −14.73 | −1.50 |

The independently checked recording passed again with the same movie digest after both channel checks were added. The picture packet hash was identical across these trials. A full decode found no unexpected black frames, freezes or silence. The handheld pan is a little unsteady. The piano distracts from the instant, around seven seconds, when the bird lifts into view and the call becomes clear. The original retains the earlier trills, the flight and a strong low gust. No intelligible speech was heard. The default stays the family's decision. The suggested microphone can include undetected words.

## What made the first recording unreliable

- A real first packet timestamp was −0.007 s. The decoder had already consumed the Opus pre-skip. Using the packet timestamp removed another 336 samples, advancing every measured event by 7 ms. For fresh Opus media read the first decoded presentation on the chosen stream within eight packets. Keep the relative start against video, including a genuine early or late track. Fail visibly if it cannot be measured. Existing pinned timelines and their derivatives keep their timing and identifiers.
- Compare five 600 ms mono windows starting at 0.15, 2, 3.53, 6.9 and 9.5 s, allowing ±1,024 samples of lag at 48 kHz. The corrected editing WAV matched the source at zero samples in each window. The decoded AAC also peaked at zero samples in all five, with correlations 0.938–0.999. The tests include an existing edition, a second track and real offsets across FFmpeg 6.1.1, 7.1.5 and 8.1.4.
- A whole clip containing a request for privacy could escape the check applied to a slightly shorter cut. Legacy transcripts without an intent label now retain that veto. The restricted words stay out of suggestions. Stereo cancellation also hid speech from a mono scan. Check each channel on the candidate before offering it.
- Repeated pairs of clicks could clear a simple energy threshold and then fail delivery. The short option requires a single local voice-checked take of 1.5–30 seconds, at least two thirds of it in the film, no detected speech, transcript, reserved passage, laughter or transcription issue, and sustained signal inside the actual range. Rehearse the candidate with the delivery AAC encoder. A failed loudness test leaves the music option available. The separate longer-recording search keeps its original range selection.

## Repeat

```sh
pnpm exec vitest run tests/discovery.test.ts tests/source.test.ts --maxWorkers=1
pnpm exec playwright test tests/field-recording.spec.ts --workers=1
```

For the licensed trial import only the WebM, choose **11**, **Vertical**, **Ternura**, local mode with voice protection and the choice of story. Compare the two sound options on fresh projects. Use `ffprobe -select_streams a:0 -read_intervals '%+#8' -show_frames -show_entries frame=pts_time,best_effort_timestamp_time` on the original. The original includes camera metadata. Keep it private, and use [the checked download](location.md) for viewing. Hashes identify particular experiments on Linux. Device speakers, physical phones and a family preference remain unverified.
