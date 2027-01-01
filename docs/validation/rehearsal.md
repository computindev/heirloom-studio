# From a new library to a familiar voice

31 December 2026 · This rehearsal followed replacement of the development host. Earlier runs in [first film](first-film.md) and [the listening room](listening-room.md) have different measurements. Use the values below with the reissued downloads. The source files, projects and private browser evidence live outside Git.

## Repeat the selection

Extract `Yellowstone-Sources.zip`, read `CREDITOS.txt`, then run `python3 reconstruir.py` from that folder. The script checks 64 sources and creates two new albums. The test verified all 241 resulting hashes and rejected a second write to the same destination. The US National Park Service catalogs mark the 46 pictures and 18 videos as public domain. The photo set has 36 high-resolution derivatives and 10 original downloads. The manifest distinguishes archive names from nine missing camera filenames. The interview's individual web page was unavailable. Its NPS multimedia record supplies the rights statement. Three pairs of photographs have distinct bytes but visually similar framing. No family relationships or single date are implied.

Import **arrival** as one selection. The prepared 200 photographs and 30 videos contain 177 exact repeats. Studio retained 40 distinct photographs and 13 distinct videos. The owner chose intimate pacing, Ternura, 180 seconds, English transcription, conversation interpretation, local processing, story selection and no opening title. After a worker interruption, a new attempt for the same run preserved seven previously measured file hashes and timestamps. Three proposals appeared after 391 s from the start of the browser trial. The first film was ready after 558 s including that interruption. The separate 11 items in **valley** are available to continue the story.

## Direct and listen

In either comparison archive extract the entire folder and open `Ver.html`. Switch by letter at the same time or jump to one of the five marked moments. Captions cover three excerpts. Inspect `datos/ediciones.json` for the approved decisions and source intervals at 30 fps, `datos/recorrido.json` for the browser journey and `datos/qa` for the technical record. The project archive adds editing media, project history and independent sidecars. Full source files are separate.

| Cut | What changed | Picture intervals | Export seconds | Integrated LUFS | Browser drops |
| --- | --- | ---: | ---: | ---: | ---: |
| A | Choose *Una voz para empezar*. Listen at 00:04. | 35 | 165.185 | −14.59 | 312 |
| B | Ask for a closer interpretation. Review a warmer color and undo it. | 40 | 88.641 | −14.57 | 114 |
| C | Replace the aerial over the explanation with field equipment. Move the aerial to shot five. Remove a distracting sunset at 02:20. | 38 | 171.936 | −14.57 | 76 |
| D | Leave the reaction at 01:33 without piano. | 38 | 24.176 | −14.55 | 88 |
| E | Bring down the last chord. Listen to the birds from 02:47. | 38 | 21.018 | −14.53 | 34 |

The actual direction was “Make it more intimate, include more photographs and keep the original voice in the second scene.” B added one still and two overlays. Two attempts at color direction exposed a defect later fixed in [the protected scene work](protected-shot.md). In C the instrument illustrates the subject. The person in that photograph is different from the interviewee. Review the choice before using an illustrative insert in a personal story.

All five FFmpeg exports decoded to 5,400 frames of 1080p H.264 with AAC, 180 s each. Each picture interval's midpoint matched its expected source with luma correlation at least 0.99975. No fully dark frames by the mean-luma threshold of 5 or continuous silence over 350 ms at −55 dB were found. Still holds were expected. The geologist's voice from source 2 at film frames [120, 362) had zero measured sample lag in each output. B and C shared AAC packets. C through E shared video packets. E reused picture and took 87.8% less render time than C. Last four seconds RMS fell from −16.54 dB in D to −28.10 dB in E.

Separate unmuted Chromium playbacks ended at 180 s. The drop column is per 5,396 browser-reported frames under varying load. File decode and display cadence are different checks. We inspected shot and join sheets, listened through A, B and E in sequence, compared B and C's matching audio and checked D's reaction. The offline comparison and project archives were both extracted, checked and played. The review included 375, 820 and 1,360 px widths. These are agent observations and local measurements. A family has yet to judge pacing or meaning.

## After the first five films

- The restored sixth revision [protected the interview](protected-shot.md). The following [two endings](laughter.md) moved the laugh and revised the chord. The live reaction makes a stronger point. E keeps the transition into evening. Try less repeated piano and a gentler crowd entrance at 02:16.
- [Browser television](living-room.md) received a 22,081,617-byte 720p rendition of E with matching AAC. The 5,400-frame picture had minimum luma correlation 0.999086 to the resized original. A remote pause at 4.655 s resumed at 4.667 s. Separate grants were withdrawn in 1.82 and 1.90 s. The browser reported 76 drops and a 34 ms wait during the full playback. [Re-exporting after the language repair](caption-language.md) retained the English track label after recovery. A second browser on the same host cannot establish living-room or network performance.
- A [search across three restored projects](finder.md) located the speaker by a sentence spanning two transcript lines and found both winter photographs only when the notebook was included.

## Reissued file identities

| Download | SHA-256 |
| --- | --- |
| Yellowstone-Comparison.zip | `b1e79ca4195b6e54c440f69d1eb0f506e73c3692e94bdb6eb622009842a8e7b4` |
| Yellowstone-Project.zip | `8ca946b77f94b54d571b4916a2fec6a913a56012eb373c2e59a4c484e7fca670` |
| Yellowstone-Sources.zip | `5a6bdf958d057a62284c8ed96f097f4043f53796f113c645fbe9bb9432162a52` |
| Yellowstone-Manifest.json | `e268f4c3acd7b91321e12f29b047e2f41b0111599d08f0f77f9d117068c53dae` |
| Yellowstone-La-espera.mp4 | `69a6f4d2a387ea76ea591e4271f05521a31fb8837623a2297bf59392f59ef461` |
