# The last chord and the last bird

31 December 2026 · Follow-up to [the first cut](first-film.md) and [offline recovery](offline-project.md). The licensed Yellowstone album is a documentary proxy. It does not establish emotional relevance for a particular family.

## Questions

Could someone give more space to people and less to the score after recovering a project? Would the same direction still refer to the right recording after picture counts changed? Would a family have to regenerate the entire picture to try another mix?

Use the separate comparison folder. Unzip it in full, open `index.html` offline and press A through E. The five downloads each include their own saved English VTT and SRT. Try the interview at 00:08, the walkway at 00:55, the first water entry at 01:10, the laugh at 01:40 and the sunset from 02:38. The media, source-level credits, approved edits, undo record, per-picture checks, transition sheets and audio measurements stay outside Git.

## Reproduction in Studio

1. Recover C locally. Disconnect the old project, imports, original album, portable export and shared media folders. Keep only the recovered library. Use the CLI or the local director with the project and catalog revision shown in Studio.
2. Ask “Pon la foto 6 en la toma 2”, “Quita la foto de la toma 34”, “Pon la foto 17 en la toma 13” and finally “Añade fotos a la secuencia”. The measured run supplied those four clauses together. Numbered photographs refer to the catalog, including intervening videos. Review all three changed stretches. A previously withdrawn overlay should remain absent on a subsequent general request.
3. Jump to frame 1600, 53.33 seconds. In the browser QA the saved shot was 13 and the new one 15. Each showed the same instant at 17.67 seconds into its proxy. “Quita la música” targeted shot 15. Undo that test. At frame 1650 the new image covers the same underlying recording. On the saved side the composer now waits for an explicit shot or a return to the proposal before sending. Acceptance is disabled while watching the saved side. A removed ending cannot silently select the last remaining shot.
4. Accept D. Then ask “Un final más tranquilo”, listen to the ending and approve E. Verify a distinct MP4 and compare both video streams with `ffmpeg -v error -i FILE -map 0:v:0 -c:v copy -f hash -hash sha256 -`. Test the originals, historical outputs and both subtitle formats after recovering E into an empty workspace.
5. For repeatable checks run `pnpm test`, `pnpm test:integration` and `pnpm test:e2e --workers=1`. See `tests/unit.test.ts` for changed ranges, matching overlays and frame alignment, `tests/agent-intent.test.ts` and `tests/agent-byok.test.ts` for assignments, `tests/local.spec.ts` and `tests/first-film.spec.ts` for the owner and agent screens, and `tests/integration.test.ts` for the packet hash and the title counterexample.

## Machine observations

All three films here are 180 seconds and 5,400 frames at 30 fps. Each has stereo AAC at 48 kHz and 1080p H.264. All 13 recordings retained their original edit starts and total on the soundtrack of 92.2 seconds. C had eight adjacent 120-frame stills. D and E fit ten 84–114 frame views in those same 960 frames, with the new white buses and walkway in album order. Both keep the complete sunset and use a field instrument over the geologist. They preserve three subtitle cues, with the short reaction joined. The recording still sounds under the photograph.

| Measure | C | D | E |
| --- | ---: | ---: | ---: |
| Photograph intervals | 25 | 27 | 27 |
| Picture midpoints traced to the source | 41/41 | 43/43 | 43/43 |
| Integrated loudness in LUFS | −14.00 | −14.77 | −14.75 |
| True peak in dBTP | −2.44 | −2.87 | −1.11 |
| Measured interview lag vs A | 0 | 0 | 0 |
| Approved export seconds | 235.671 | 287.064 | 50.789 |

- The [water entry experiment](ambience.md) held up through mastering. Whole-film RMS steps at 70.17 and 143.73 seconds went from +14.23 and +6.77 dB in C to −1.16 and +0.34 dB in D.
- The final 3.90 seconds in E measured 10.35 dB quieter than D. The 177–178 s chord dropped 10.44 dB. This is the whole mix. Mastering shifted the interview by −0.97 dB and the birds by −1.47 dB. Speech alignment held. The last four seconds of the music bed are capped at −18 dB before mastering after a six-second taper. The caps shorten proportionally on brief films.
- Both encoded video streams hashed to `7c64ce6ffeea099ea37a0f59f1c1cdef0fd590c18e4386e5c8140cd03fb74f34`. D and E have different complete file digests. The 82% saving compares these two exports and will vary by film and machine. The second mix reused a verified picture, then the complete export was decoded and checked.
- All five films played offline. E reached the end after 184.3 seconds with two waits and 380 dropped display frames in Chromium on the shared host. In a matched replay of D, 720p reduced browser drops from 218 to 50 with the same audio. It is a case for an optional lightweight viewing copy. Preserve the full master. Physical TV verification is outstanding.
- The second portable project verified 350 entries, then opened in an independent offline workspace. All five distinct movies, sound and subtitle tracks were seek-tested. The source check matched all 53 archival assets, 230 selected items and 230 imports. The comparison page was exercised at widths 1440 and 375 offline. At 7.2 seconds all five versions retained the paused playhead and active cue. Rapid keyboard changes and D to E while playing worked with no HTTP requests.

## Decisions and limitations

Use a shared movie frame for comparison and compare the source frame and visible insert before a targeted edit. A shared ordinal misdirects instructions after an insertion. Preserve explicit exclusions during conversational changes. The comparison uses proxies and approximates the music. It does not reproduce the final encoder, transition or loudness pass.

For a sound change, require a matching prior publication, picture decisions, render inputs, FFmpeg version, dimensions, frame count and digest. A visual change or absent evidence takes the normal full render. Independent verification still applies. Revisit the reuse test when implementing new visual properties or a different renderer.

The full films were listened to in sections. The transition sheets and still sequences were inspected. The new middle has human activity and more varied dwell times. The interview cut from snow to summer can suggest a seasonal jump. The source captions and archive should make the different visits clear. In the listening assessment E has the strongest ending. It lets the birds finish the thought. The middle still needs a stronger turn in the story, and the musical idea repeats too often. A family has not yet told us which version they prefer.
