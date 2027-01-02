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

## Listen to another part of the same recording

**H124 · 2 January 2027.** A recording can have more than one exchange. After one suggestion is hidden, **Buscar otro fragmento** checks for a different passage without playing it. **Recuperar sugerencia** can restore the last dismissal if it still refers to the same passage. An owner who accepted it in a later film should never be shown an unrelated substitute as an undo.

The device remembers up to 32 dismissed source intervals for the chosen film in the private notebook. At that boundary the owner can go back or clear the list. Changing the film or choosing **Desactivado** forgets the dismissals. An old media address cannot play a later suggestion. Newly confirmed changes stop playback in other tabs even if the refresh of the card stalls. Another open search retains its own selection. Portable films and editable archives leave this private history behind.

### While we wait

I used five public NPS sources from the [mixed album](distinct-album.md). A winter photograph of the steam column by Neal Herbert opens the film and a still by Jim Peaco closes it. These pictures do not document the same visit. The test recording is the same 29.1 s Old Faithful shot identified above. Archive names use the title **Mientras esperamos**.

| Decision | What changed |
| --- | --- |
| Start with a 12 s edit | Show the recording at [520,640) between two photographs. Both exchanges lie outside the edit. |
| Play the first suggestion | [0,204), a remark about how bright the sun is. I could hear a person speaking about a photograph before the eruption. |
| Hide it, restore it, then ask for another | [331,462), two reactions as the geyser begins. I hear “There it goes” and “It's going”. The recording is noisy. The speakers and their relationship are unknown. |
| Try the second | The first implementation went from frame 639 back to 331. The corrected offer led to frame 331 after the opening photograph at 4 s. Undo restored the previous cut. Exporting the new arrangement gave 491 frames. |
| Listen again | The omitted stretch [462,520) made a jump in the wind. Keeping it through 640 gave 549 frames. Extending to 873 brought a second voice but a hard gust right before the photograph. |
| Keep edition 6 | End at 827. The quieter remark stays. The sharpest part of the gust goes. Leave the microphone alone through [331,827) and soften the return to piano over the photograph. The 736-frame result lasts 24.53 s. |

At 320 and 390 px the review and undo were reachable by keyboard. There was no media request on suggestion alone, no off-host request and the earlier media URL returned 404. Both passage files peaked at zero offset against the 48 kHz original, with correlations of 0.999988 and 0.999872. In the finished mix the full reaction [361,435) measured 0.992400 over 118,400 samples. The offset remained zero. Each individual frame exceeded 0.9998. The gain climbs by nearly 6 dB through those words. An overall correlation target of 0.999 therefore failed. A steady gain trial made the first words clearer to my ear and the wind stronger. It remains a separate listening comparison.

The preferred film SHA-256 is `da60d7c54a03ba327791f8652114681c34186c06329cb8cd1290ff7bc06cf952`. Programme measurement was −14.83 LUFS and −1.79 dBTP. The offline comparison includes the early and later films, both raw suggestions, Spanish subtitles and a randomized replay of two mixes matched at −22.08 LUFS. The editable kit passed recovery of six versions and the hashes of five originals in a fresh library. Household preference is unknown.

```sh
pnpm exec vitest run tests/unheard.test.ts tests/discovery.test.ts
pnpm exec playwright test tests/which-exchange.spec.ts tests/finder.spec.ts --workers=1
```
