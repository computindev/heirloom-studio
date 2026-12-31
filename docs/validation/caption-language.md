# Caption language after private recovery

A public-domain Yellowstone film had playable subtitles after recovery into a fresh library, but its TV entry lost the English language label. The portable format preserved the subtitle files without the revision’s recorded language.

Portable v1 copies now store the recorded `en` or `es` in optional `revisions[].speechLanguage` metadata when that revision’s subtitles are included. A compact copy without transcripts or subtitles omits the language. The current reader accepts older copies, and a legacy subtitle track without a recorded language stays unidentified. Older strict readers may reject copies containing the new field. Use a current Studio reader to recover those copies. Standalone MP4 and subtitle files retain their existing format.

`pnpm exec vitest run tests/archive.test.ts tests/captions.test.ts tests/tv.test.ts --maxWorkers=1` checks the local recovery path. The original implementation failed the English manifest assertion. The updated round trip verifies and restores multiple revisions, stages English, Spanish and legacy unidentified tracks through the TV contract, keeps the language absent when a grant excludes subtitles, and checks that another archive retains the caption hashes and per-revision metadata. The fixture uses synthetic media and transcript metadata.

The five-revision Yellowstone legacy archive also passed CLI verification and restored into a separate Linux library. All five films remained eligible for TV with their pinned subtitle tracks. The latest film staged its track with language still unidentified. TV validation used the local library and publication schema.

`pnpm exec playwright test tests/captions.spec.ts --workers=1` passed in local Chromium. The three tests covered Spanish caption controls and downloads, and verified browser track and download language behavior for English and unidentified subtitles.

## Browser receiver check with licensed media

A second export from the original English-language NPS project wrote five language labels. The five MP4s, five SRT files and five WebVTT files were byte-identical to the earlier copy. The 296-file bundle verified and opened in a separate local library. In isolated Chromium, a QR pairing and specific approval of revision 5 with captions let a new 1920 × 1080 browser receiver play the original MP4. It matched the SHA-256 of [cut E](rehearsal.md). At 4.582 s the English line appeared above the controls, the track reported `en`, and revocation removed playback access. The browser observed no external requests or page errors. The earlier bundle still plays with unidentified language.
