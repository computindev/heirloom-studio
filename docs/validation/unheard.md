# A voice outside the family film

An owner wants to hear what was left behind without scrubbing through the original recordings. From Home, open **Voces fuera del montaje** and choose one finished film. A candidate describes a clip number and a time. It never names the speaker or quotes a transcript. The recording can contain wind, voices or both. Play only on request. Dismiss the suggestion and recover it later, or switch the choice to **Desactivado** to clear the preference.

## Keep the discovery private

- The default is off. The selection lives in the local private notebook database, scoped to one project and its catalog. A newer export invalidates old playback. An unchanged passage stays dismissed across title or color changes. A new index needs a new selection. No choice or listening history accompanies a family viewing copy.
- Omit excluded originals, duplicates, failed analysis, synthetic annotations, missing proxies, uncertain timings, incomplete words, private exchanges and deliberately muted recordings. Look for speech spanning 36 to 900 frames. Prefer a recording already heard elsewhere. Reject any candidate that overlaps a shot in the edit, including a muted or covered shot.
- Approval is required for the film. Check the current publication and the exact source passage before and after encoding. A previously valid URL must stop working after dismissal or withdrawal. The bounded player offers no automatic jump to the full recording. A copy already received on a device cannot be recalled.
- Independent review reproduced a stale playback request after dismissal and a missing proxy that hid a valid second recording. Both cases have regression checks. An older lab copy lacked the publication checkpoint. The owner now gets a recovery instruction instead of an empty success.

## What surfaced in the licensed collection

I rebuilt the editable I edition from the [230-source kit](distinct-album.md) and verified its index of 1,416 files and 2,045,122,755 bytes. The restored third version had 39 shots across three minutes. The movie SHA-256 was `5644226dcc56d9e7401ad1caba82c077776f37a68e9dc480f0436271c6db1f63`. It had no prior local preference or TV grants.

Clip 87 was [Old Faithful, initial eruption](https://www.nps.gov/media/video/view.htm?id=C2A88982-A52B-4A64-8F23-68031E322E33), NPS / Neal Herbert, public domain. The source SHA-256 was `c2e1b1ca1d3399b1793d8a42dacb21d6d597027070b8dfb5eb3dc46cc970ec9a`. The edit already used frames [14,193). The detector identified two more spans [361,395) and [406,435). I heard a short reaction and a reply through the wind. The extra second before the first detection kept the beginning audible. The 27 frames at the end let the sound settle. No relationship or exact wording is inferred.

The separate passage [331,462) lasts 4.37 s. Its SHA-256 was `12c20f0179e374c33c089626e4d16a65793d98b5bbb363a30c982e40665f16f7`. The 48 kHz mono comparison against the source and the editing WAV peaked at zero offset with correlation above 0.9998. The 390 px Chromium run made a single media request after the press, with a private no-store response. Three unmuted runs without screenshots each decoded all 131 frames with zero reported drops. Capturing screenshots during playback did cause drops. Disabling in another tab stopped the player. A repeated request returned 404. The master and source digests stayed unchanged. No outbound requests were recorded.

## Repeat

```sh
pnpm exec vitest run tests/unheard.test.ts tests/finder.test.ts tests/discovery.test.ts
pnpm exec playwright test tests/finder.spec.ts tests/which-exchange.spec.ts --workers=1
```

The browser exercise uses fictional speech with FFmpeg flite. The real check used a clean local restoration and the actual recording. Recognition and emotional value remain questions for the family. This exercise covers listening and dismissal. It does not add the passage to the film.
