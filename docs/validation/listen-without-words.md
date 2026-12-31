# Listening when there are no saved words

In a local project with voice protection, open the project summary and follow **Revisar en Clips**. The summary counts recordings and playable intervals. The filtered Clips view opens each interval in its editing proxy at the detector's saved start, then stops at its end. Use the arrows to move between intervals, or reset the filter to return to the catalogue.

## Evidence and privacy

A candidate needs a video with audio, a valid detector interval and no saved words. The filter skips simulated analysis and recordings with timing boundaries for deliberately withheld speech in a portable copy. The summary shows counts. Clip descriptions stay in Clips. A detection can be ambient sound. Listening and identifying who or what is audible remain the owner's decisions.

Previously, a single counter combined successful transcription with no usable words, missing local tools and execution failures. Existing projects cannot identify the cause from that counter. New local runs keep an empty transcript when decoding and alignment finish without usable text. A missing executable or model, and an execution or decoding failure, leave a separate per-source diagnostic in the project's local evidence. The portable format is unchanged. The current project and its saved proxy suffice to listen without a transcription model, a cloud connection or another export.

## Verification

- The licensed Yellowstone A catalogue had 53 clips and two old warnings. Five playable intervals belonged to clip 36 and two to clip 45. Their first intervals started at source frames 30 and 134. Clips 2 and 32 already had words and stayed out of the review. This check used catalogue timings.
- On the revised local project, a 390 × 844 browser followed the summary, reloaded the deep link, and played all seven intervals with sound, stopping at the stored end of each. Two recordings remained in the list. No external browser request or horizontal overflow was observed. Separate listening to both source recordings confirmed conversation, including Mandarin in clip 36, and crowd voices over noise in clip 45. There is speech elsewhere in both recordings. These are starting points for review. The original warning does not identify a cause.
- Run `pnpm exec vitest run tests/clip-search.test.ts tests/unit.test.ts` for bounded candidates, withheld words and the three local transcription outcomes. The CLI boundary test uses a synthetic audio source and controls the CLI's response.
- Run `pnpm exec playwright test tests/listen.spec.ts --workers=1` for the project link, reloaded filter, source playback at 2.50–3.00 seconds, and return to the unfiltered catalogue. The browser fixture uses synthetic media, has one example of an older warning and blocks external requests. The Playwright report includes the summary and filtered results.
