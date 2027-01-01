# Which sound belongs with the bird?

IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

## A listening decision

At first the phone buffets the microphone. A rapid call comes through, there is a lull, then a sliding whistle as the bird lifts out of the grass. The piano is gentler, and it takes the call away entirely. I would show the family the lighter wind first and leave the recording alone until they choose.

The source, rights, uncertain day in June 2026 and [phone synchronization evidence](phone-recording.md) are the same for all three editions. [Bird in Lamar Valley](https://commons.wikimedia.org/wiki/File:LamarValley3-10Am140626.webm) by ערן, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Each edition is an 11-second excerpt, re-encoded, with a mastered recording, optional bass reduction, or a local Walzer piano score. Keep the credit and change notice with each copy.

## What to try

1. With a single short phone video, choose to compare stories locally and protect voices. Select **Escuchar el ambiente**. **Reducir viento** starts off. Toggle at the whistle and repeat. On the real phone recording the switch from 0.883477 s to 0.866666 s stayed within a frame. A hidden player, a paused frame, mute, playback rate and volume survived separate browser trials.
2. Approve the recording. Compare again in **Montaje**, undo and redo. The filter requires the checked complete excerpt. Shortening it, changing the gain, reordering the shots, protecting a different passage or changing what plays requires a new listening decision. The piano stays separate.
3. Save the unfiltered edit. Open the filtered edition from history, listen and recover it as a fresh version. Restore a private project on a clean workspace. Play that third version and check that its filtered audition still matches the first.

## Evidence from listening and the exports

Five matched passes compared the untouched microphone with 120, 220, 350 and 480 Hz high-pass filters. The first gust still dominates at 120. At 220 the whistle is easier to follow and there is still air around it. At 350 the gusts begin to sound papery. At 480 the remaining wind competes with the whistle again. The two-pole 220 Hz setting is a choice for this kind of clip. It removes some natural bass, leaves the initial gust audible and cannot separate a voice from wind. Detection can miss voices. Review the passage before sharing.

| Edition | LUFS | True peak in dBTP | SHA-256 of the MP4 |
| --- | ---: | ---: | --- |
| 1 and 3 · less wind | −14.77 | −1.61 | `2a2f0a023a6561ef3ac6d923968fee44b451207558e8bbe50908ff51a3c0bfe0` |
| 2 · microphone | −14.73 | −1.50 | `9614e4431062eb79ef3d6ba5985f1ace99cf43349f7c24e3e852e48099802370` |
| Separate piano | −14.74 | −2.01 | `c8f24383cd1699a48b10868988ee0745844b61e9aefc60654e216ecb72ae445d` |

- Each 1080 × 1920 export decoded to 330 frames at 30 fps with stereo AAC at 48 kHz. I reviewed all three tracks, the full take and both internal act boundaries. No detected black stretch over 80 ms, unintended freeze over 350 ms or silence below −55 dB for 250 ms. These phones can shake. There is no digital stabilization.
- Both microphone editions had the same video packet hash. Each of their audition tracks matched the corresponding full export's audio packets. The peak correlation in five 600 ms windows had zero sample lag against the matching source treatment. The filtered comparison used the same filter on the reference. In a whole-take stereo Welch measurement with 9,600-sample windows the finished filter reduced 40–150 Hz by 4.93 dB and raised 2–8 kHz by 6.58 dB. Both the calls and the wind contribute.
- The three-version private backup passed verification and recovery. The fresh Studio produced the same audition hash. The owner's offline comparison uses one 540 × 960 picture and all three original AAC tracks. Desktop Chromium at 320, 390 and 1320 pixels played and switched the tracks with zero network requests. Display drops ranged from two to seven frames including seeks. Physical phone playback and listener preference remain unverified.

## Failure and recovery

A missing full-size master allows an audition from the two verified preview files. Removing or changing the microphone WAV blocks it. Restoring the matching WAV allows a retry. No silent switch to the proxy track. The published MP4 has its own receipt.

An independent tester killed a worker after **Buscando historias**. Originally the recovered cut lacked the wind choice. The catalog now carries the matching digest. After the real lease expired, the next worker recovered it and repeated the sound check. A request longer than the footage followed by a shorter target takes the same path.

A historical edition with no saved adjustments originally inherited a later −6 dB mix during preview. Both the default and filtered historical proposals now play their own sound. Adding a second clip while reduction is active preserves the current catalog, approved film and matched audition. Once the owner turns the filter off, the larger catalog can be saved without the stale receipt. An independent three-revision, 17-file archive passed export and verification. The repeatable check also restores the larger catalog in a separate process. Export and recovery now check the same microphone binding.

A valid but different WAV replaced the approved recording twice, once per wind setting. On the pre-verification worker the audition rejected it but the cache still returned success. With [delivery input verification](phone-recording.md) in place both requests fail. Each previous film remains available. Replacing the correct WAV allows reuse of that film. The next veto retains the latest successful delivery receipt.

In the companion offline comparison, a keyboard shortcut used to leave focus on the page after changing mix. The new player takes focus if the old one had it. At 320 CSS pixels the three settings fit directly under the picture. Replayed all three eleven-second copies with no outbound requests or script errors. This exercise used a browser, with no assessment on a physical phone.

```sh
pnpm exec vitest run tests/wind-cycle.test.ts tests/agent-tools.test.ts --maxWorkers=1
pnpm exec playwright test tests/field-recording.spec.ts --workers=1
```
