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

## Keep the recording the owner heard

In an independent reproduction, an apparently valid second WAV replaced the editing copy after listening. The audition rejected the change. The worker accepted the new microphone and reused its MP4 on the next export, even after the first WAV returned. A locally unmodified original cannot by itself prevent this error.

- The worker now verifies the score and the complete editing receipt of each selected source, including inserts, before the frame review and cache lookup. Existing receipts cover the master, proxy, posters and any WAV together. A missing file from that set stops the job even when its own part of the shot is quiet. Unselected clips and camera originals are not read. Verification time scales with selected file sizes, including on a cache hit.
- File identities are checked again before storing a generated photo movie, after rendering and before publishing. A changed disposable photo movie is rebuilt from the still. A valid red/blue swap and a replacement while the photo waits to be encoded exercise these cases. Review stills and their blur assessments depend on the current local movie identity for both engines.
- New whole-film and picture reuse keys include selected editing receipts. An old cached film for these shots may be rendered once more. Already published films retain their original bytes and remain available. Older clips without receipts retain the previous behavior. This check cannot establish their past contents.

The real repeat imported the same 12.43 s WebM into a clean library and selected the original sound. With Bloodshot and its FFmpeg backend the 330-frame film measured −14.73 LUFS and −1.50 dBTP. The AAC packet digest matched the corrected cut, `ae4d0980c5744e2ec8b2c06fe097bea98ef0d1b58c92069b15b4eadfaf608118`. The new picture encoding differed. I watched the field and the bird lifting, then heard the calls and wind again.

1. Exchange only the editing WAV in the disposable library for valid 48 kHz stereo noise of the same frame length. Keep the first WAV separately.
2. At 390 px, select **Exportar de nuevo**. The worker refused the change and showed recovery guidance. Download the previous film in **Vista previa**. The original MP4 and download both had SHA-256 `eaf77fd3ff8998b389a34dd402e0a8926a2055948c20e4eb9f07bc845ee6d05e`.
3. Restore the editing WAV and choose **Reintentar**. The same MP4 passed verification and was reused. The WebM retained its original checksum and the browser made no external requests. This is a controlled file substitution, not a hardware failure test.

## Repeat

```sh
pnpm exec vitest run tests/discovery.test.ts tests/source.test.ts --maxWorkers=1
pnpm exec playwright test tests/field-recording.spec.ts --workers=1
```

For the licensed trial import only the WebM, choose **11**, **Vertical**, **Ternura**, local mode with voice protection and the choice of story. Compare the two sound options on fresh projects. Use `ffprobe -select_streams a:0 -read_intervals '%+#8' -show_frames -show_entries frame=pts_time,best_effort_timestamp_time` on the original. The original includes camera metadata. Keep it private, and use [the checked download](location.md) for viewing. Hashes identify particular experiments on Linux. Device speakers, physical phones and a family preference remain unverified.
