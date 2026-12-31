# A voice across a still photograph

31 December 2026 · Local documentary trial · STORY-001, 002, 003 and 007

The question was whether someone could select a mixed album, choose a story, preserve a voice and revise its pictures without learning timeline editing. This was an instrumented editorial exercise with licensed public media. No participating family has evaluated it.

## Reproduction

1. Start Studio and one worker with FFmpeg and, optionally, local Whisper. Use isolated import and workspace roots. Run `pnpm test`, `pnpm test:integration` and `pnpm exec playwright test tests/first-film.spec.ts --workers=1` for the repeatable boundary, sound and interaction checks. The public media pack is separate from Git. Its per-item manifest, original URLs, credits and checksums are supplied with the trial.
2. Select 200 photos and 30 videos in one upload. Choose 180 seconds, landscape, the tender score, local manual mode, voice protection, English transcription and the option to choose a story. In a disposable workspace, interrupt only the test worker during indexing. Restart that worker with the same roots and inspect the new attempt after the lease expires.
3. Audition the options. Select the voice-led cut. Download the first verified film. Compare the original recording with the line starting four seconds into the movie.
4. Type “Make it more intimate, include more photographs and keep the original voice in the second scene.” At frame 240 switch between saved and proposed versions. Try a warmer color, undo that change and confirm the inserted pictures remain. Pass the proposal to review, accept it and download again.
5. Open the file outside Studio. Verify both streams, full playback, the source of every picture, protected audio alignment and the hashes of the originals. Inspect each transition and listen to the film. Check the final minutes against the opening promise.

## What the album actually contains

The Wait at Old Faithful uses 40 photographs and 13 videos from documented public archives. A [field interview with park geologist Henry Heasler](https://www.nps.gov/media/video/view.htm?id=09B094D2-0DE8-4C89-A3D9-DF15E6C00484) supplies the voice. The test author arranged the file order and prepared a single 8.10 s excerpt from 8.65 s of that interview. The collection spans different visits and years. We make no claim of kinship or shared travel. The app did not discover the interview in an uncurated camera roll.

The 230 entries contain 177 exact duplicates for a controlled load and deduplication test. It would be misleading to extrapolate the processing time to 230 distinct assets. The picker uploaded 301,479,248 bytes. The manual interruption preserved all eight earlier index timestamps. A new attempt on the same job produced 53 distinct assets with zero exclusions. A separate hash audit matched all 53 archive sources, 230 selected files and 230 imported copies. Each cut and overlaid still traced to a source in the selection manifest.

## Machine evidence

| Observation | First film A | Directed film B |
| --- | --- | --- |
| Encoding | H.264 1920 × 1080, 30 fps, 5,400 frames | Same |
| Sound | AAC stereo 48 kHz, −14.32 LUFS, −2.93 dBTP | AAC stereo 48 kHz, −14.26 LUFS, −2.01 dBTP |
| Shots and picture intervals | 35 and 35 | 35 and 41 |
| Picture midpoints compared with indexed sources | 35/35 | 41/41 |
| Shortest measured source correlation across midpoints | 0.99026 | 0.99026 |
| Score under second scene | Off | Off |
| SHA-256 | `eab21312afacb24a000f7f493be2511d5cd9f6c5e3dcb18a8e09057a7ff65e43` | `b43f6518aaa8986564354fd41bdbc462505e953441200209c8567cef9e951529` |

- Local Linux, four CPU quota, FFmpeg 7.1.5. The interval from observing the queued job to the ready options was 438.7 seconds including interruption. The first export took 287.9 seconds from selection. The app offered 40 photos plus 13 videos in album order, 40 plus 7 in the photo-led story and 22 plus 13 in the voice-led story. The 375 px viewport had no horizontal overflow.
- The speaker is on screen at 4.00 s. In B the aerial fills frames 181 through 300. The speaker returns at 10.03 s and the shot ends at 12.07 s. The whole passage had zero measured relative lag between exports and normalized correlation 0.9995. Waveforms are compared with the indexed recording on its aligned timeline. The original container has a 33 ms stream offset. Loudness normalization and AAC change sample values.
- Both decodes reached 180 s. A played inside Studio and was seek-tested independently. B played from a standalone file in Chromium. The browser reported dropped display frames under load, including 288 during B. The encoded frame sequence was complete. This does not establish smooth playback on a television.
- Neither export had an unexpected video freeze or a continuous half second below the silence threshold. Twelve near-black frames at 16.07 s coincide with the station door opening from darkness in the original footage. The speaking voice, background crowd and the geyser have different dynamic ranges. Automatic transcript and voice detection remain fallible.

## Editorial judgment

The audible breath in the middle of the geologist's sentence survives the photo swap. The last long sunset in A with quiet field sound works better than B's brief jump to night and back. The second version tempers the loud roar near 2:17, with about 6.4 dB less energy in a four-second mono sample. Equally spaced four-second photographs in the first minute still feel mechanical. A second visual review preferred a closer human detail to the wide aerial. Proximity in a folder cannot prove that two pictures belong together.

The alternate instrument was auditioned separately so timbre and edit changes can be compared. A failed AAC pass on that experiment exposed a defect. The first mix peaked at +0.15 dBTP, then the safety retry had enough headroom but missed the loudness range at −15.09 LUFS. Reusing that envelope from the PCM master with +1.09 dB gain measured −14.00 LUFS and −2.44 dBTP in the experiment. Full decoding and the original acceptance limits remain mandatory. Old approved films keep their saved music.

## Limits and decisions

The editor stores one optional photograph on an audible shot. The renderers split picture intervals only. This avoids creating a second audio timeline, changing caption timing or opening an unselected microphone. The owner can replace or remove the photograph. Reconsider multiple inserts and adjustable windows when the fixed middle interval obscures expressions or a family asks for precise timing.

Discovery uses explicit signals, order and material coverage. It cannot establish a tradition or identify people by itself. No private library, remote model, live OAuth, paid API, cloud storage, television hardware or human satisfaction was tested in this trial. Spanish dialogue, synthetic clips and Bloodshot have separate checks. The long films here used FFmpeg.

## Third listening pass and standalone replay

Revision C keeps B's picture decisions and changes the instrument, using a fresh generation of the same built-in score. The accepted file SHA-256 is `e42803e86974f1046cf60e14c641b3d21d6dcbad82aa80f258cb8f60a860e786`. It has 5,400 frames, −14.00 LUFS and −2.44 dBTP. All 41 picture midpoints traced to their intended sources. The full three minutes were auditioned in six 30-second sections. An overview and samples on both sides of every transition were inspected. The interview breath and laugh survived. Roaring water at 70 and 144 seconds still enters abruptly. Try quieter onsets without altering a voice or the sunset birds. The mechanical run of four-second photos and premature nighttime insert remain.

A second offline Chromium run played the three standalone downloads at normal speed, with sound enabled and no simultaneous film encoding. Each ended and reported 5,400 total frames. The following figures record browser presentation on the shared Linux host. The cause of dropped frames has not been isolated.

| Film | Wall seconds | Browser-reported dropped frames | Waiting events |
| --- | ---: | ---: | ---: |
| A | 180.55 | 41 | 1 |
| B | 180.97 | 109 | 1 |
| C | 184.02 | 359 | 2 |

The [fourth and fifth cuts](listening-room.md) revisit the water entries, rhythm and last chord. The [portable-project trial](offline-project.md) checks that all three films and the exact edit history remain accessible without the initial Studio instance.
