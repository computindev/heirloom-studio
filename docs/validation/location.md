# Sharing the film without the phone's location

IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · HUMAN_VALIDATION_PENDING

**What changed.** Opening the same phone video as a contribution revealed that the FFmpeg chapter download carried the recording location. The offline family viewing copy already removed it. A separately tested Bloodshot export also lacked these tags. Reusing the viewing copy's remux lets the family download the earlier edition without changing which film they approved.

## What the owner can do

1. Keep previously downloaded files and private project backups private. Open **Vista previa** in the updated Studio and download the film or an approved chapter again. Update the local TV service before continuing an existing screening. No one can withdraw files another household already received.
2. For a story with an agreed credit, use **Crear una copia para ver en familia**. It includes the chosen names and titles in the viewer and guide. An individual MP4 has the picture, audio and any titles already visible on screen. Supply required credits alongside it.
3. Check what is visible and audible. The file name, dialogue, captions and image can all identify a place. This change covers container and stream tags and chapter markers. It does not anonymize people or locations, analyze individual H.264 data units, or strip information encoded inside image or audio samples.

## Checks on the old edition

The source is [Bird in Lamar Valley](https://commons.wikimedia.org/wiki/File:LamarValley3-10Am140626.webm), by ערן, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The edition is an 11 s portrait excerpt with the recorded sound, converted to H.264 and AAC. The GPS values in the public recording are deliberately omitted here.

- An independent Chromium run imported a contribution, approved the film and played both chapters. The standalone chapter had two location tags. The family copy had neither. Its visible credit and guide excluded the notebook.
- In a second local library I opened the approved story at 390 px, downloaded chapter two and then downloaded the same contribution from its own project. They both matched the earlier family copy. The saved film, its receipt and the original bytes stayed unchanged. Range requests returned 206 and the exact requested bytes with no-store. Neither browser contacted another host.
- On that same project FFmpeg skipped the tagged render cache. The next render reused the new, verified export. Bloodshot then produced an independent clean film. Both retained 330 frames, −14.75 LUFS and −1.56 dBTP. The old approved file stayed accessible to its chapter. [Paired TV checks](private-tv.md) include a grant that predates the fix and a restart.
- The new synthetic test initially failed for the first film, the remix, the private MOV, the proxy and the WAV. The fresh builds passed. An older project with no movie receipt can play its film locally. Restoring a missing legacy WAV reproduces its original editing receipt. A synthetic 400-chapter input exposed a probe output limit. Reading only chapter IDs keeps the names out of that inventory.

| SHA-256                                                            | Item                                                         |
| ------------------------------------------------------------------ | ------------------------------------------------------------ |
| `fadbd869e91eb608719471c37bdcae6e0d12c2a2dea875bb95e2cb3bf50beefa` | Licensed source                                              |
| `a6cca64db82c13757c1f317f9eb0338761dcc26fbfe882ab0d80987a5665fe3d` | Original approved MP4 in the private workspace               |
| `ad2087dbd55c72efbc97cf20820f6422dc170fd3ec9945cddfdd6586a6f757a2` | Chapter, project download and viewing copy after tag removal |
| `25df5035269d6b14eaee77df247295da56b539d4d601ec5fac901183fb9f98cc` | Encoded video packets, unchanged                             |
| `297a456c6a662248b82b05befcae119a8cb709e5b29a285747e8424bf42ee53b` | Encoded audio packets, unchanged                             |
| `2a00920e99577d01e3a8ca2ec28babab506ef235d43d78ef797350e422d3acf2` | Fresh FFmpeg 7.1.5 export                                    |
| `9a8520ab72526c5163d94aa5ef75a998dc50884dcd066986d887eb1fe37afaa7` | Fresh Bloodshot 0.1.1 export                                 |

## Repeat

```sh
pnpm exec vitest run tests/credits.test.ts tests/source.test.ts tests/archive.test.ts --maxWorkers=1
pnpm exec playwright test tests/chapters.spec.ts tests/compare-exports.spec.ts tests/recording-check.spec.ts --workers=1
```

For a manual comparison use `ffprobe -v error -show_entries format_tags:stream_tags:chapter=id -of json film.mp4` locally. Compare `ffmpeg -v error -i film.mp4 -map 0:v:0 -c copy -f hash -hash sha256 -` before and after delivery. Repeat with `-map 0:a:0`. Keep tag values out of shared logs. The independent synthetic check retained both packet hashes and the exact AAC endpoint on Linux FFmpeg 6.1.1, 7.1.5 and 8.1.4.

## Decisions and limits

The original master stays private. Removing tags in place would invalidate verification, editorial history and explicit chapter approvals. Fresh derivatives omit global and stream tags and chapter data. Both render paths inspect the final file before publication. Old approved files get a separate local viewing file on demand when needed. The first request can take extra time and up to another movie's worth of storage. Checks of the original and derived file identity guard later ranges. A failed check blocks that read. The app can regenerate the derivative from the original.

Previously saved editing media, including proxies, personal backups and originals, can contain source metadata. Keep them in the owner's library. Editing copies have a different purpose from [family viewing copies](../portability.md). A fresh import from originals creates new editing files. Transfer to a physical television, QuickTime handoff and native macOS playback remain unverified.
