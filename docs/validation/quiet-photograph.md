# Give the last photograph time to settle

H100 · 1 January 2027 · Editing and sound

**When the people in the frame have stopped moving, I want the music to give the last picture a little time, so the change of shot is what I notice.** In a ten-second film, a 150 ms music release beside a quiet field recording landed just before the final piano note. The chord jumped out of a cut the owner had already marked **Un final más tranquilo**.

## Hear the change

Use the four originals and ten-second edit from [the comparison of two expressions](favorite-expression.md). With photo 4 selected, turn on the microphone in the second shot, choose **Íntima · −18 dB** and **Suavizar la música entre las tomas**. Leave **Suavizar el ambiente al exportar** off. Turn on **Un final más tranquilo**. An older quiet ending offers **Mantener la música baja al pasar a las fotos** for the same choice. Try **Escuchar el paso a las fotos del cierre** before and after, then undo and redo. Transition playback leaves the single-shot loop. Confirm the version in Montaje before saving.

The local Director and [agent](../agentes-cli.md#escuchar-el-paso-a-la-última-foto) also understand “Keep the piano low over the last photo”. A photo-specific command outside an eligible closing sequence leaves that change unconfirmed. The local planner evaluates the score on the resulting cut and duck level. The BYOK tests use recorded test responses with mismatched scope. No external model saw any images.

## Why the first fix failed

The original mix already had a gentle closing ceiling. At frame 181 of 300 it still allowed much more music than the −18 dB duck during the recording. Three local trials held that lower level or allowed a 4 or 8 dB lift. Before encoding, the held chord lost almost 10 dB. In the finished AAC it was 0.45 dB louder. The previous mastering reference removed the earlier bridge too. The edit measured −18.51 LUFS against that reference and ordinary fallback mastering filled the space again.

Keeping the earlier bridge and returns in the reference let the master change just the chord and a small overall trim. In a blind machine listening pass, the slight lift felt warmer than a completely flat hold. The old release hit twice, at the photo change and again on the final note. A second issue remained at the edge of the recording. The sixth export used the existing optional ambient fade to ease the wind out. There are two little bird calls, no recorded dialogue and no inferred relationship between the subjects. Subjective preference remains open.

## Scope and preservation

Only an explicit new quiet ending or upgrade adds `photoEnding`. The preceding microphone must have measured sound, keep its score and have a completed local voice scan. Speech, reserved speech, transcript, laughter, an overlay, a muted score, a loud ambient fade or a silent recording disqualifies the transition. Earlier photographs keep their own pacing. A final run already in the usual closing window starts at the duck gain and allows a smooth rise of up to 4 dB before the usual plateau. The return is bounded by the quieter of all applicable envelopes. On a very late photo, if the selected duck is deeper than the −18 dB plateau, that lower level simply continues.

The monitor checks the trimmed stereo recording before playing and marks an estimate when the check fails. The FFmpeg mixer evaluates the same curve on its 240-sample clock. Earlier saved settings still use the earlier render identity. The additional mix identity depends on the arrangement and catalog when the closing run is a candidate. An old movie stays in history. The same public images and original timing passed the new and legacy comparisons. Delivery still requires decoded AAC at −14 ± 1 LUFS and no more than −1 dBTP. A sufficiently short or unusually quiet cut can require independent normalization, reducing the audible contrast. A per-shot microphone change retains the strict reference rule and can reject a mix that cannot meet both targets.

## Results

All seven Bloodshot 0.1.1 exports were 300 frames, 1920 × 1080, 30 fps. The first control and revision 1 are the paired expressions. Revisions 2 and 3 tested a full pause and a lighter −7 dB blend. The final three versions used identical cuts and identical decoded pictures in the 96 × 54 luma comparison across all frames. Levels below are RMS of the interleaved decoded stereo samples at fixed playback gain.

| Version | Field 3.35–5.90 s | Change to still 6.04–6.20 s | Chord 6.69–6.87 s | LUFS | dBTP |
| --- | ---: | ---: | ---: | ---: | ---: |
| 4 · earlier ending | −20.49 | −16.89 | −10.06 | −14.53 | −2.00 |
| 5 · held entrance | −20.03 | −28.70 | −15.92 | −14.89 | −1.30 |
| 6 · softer wind | −20.03 | −28.69 | −15.91 | −14.89 | −1.30 |

Revisions 4 and 5 correlated at 0.99993 over 3.35–6.02 seconds. Before mastering, the first 181 frames of stereo PCM match. The fifth film's AAC packets match the blind choice. An independent check found that reducing only the microphone by 6 dB could still lift this chord to −9.45 dBFS. Keeping the earlier chord in the reference for a trimmed recording too gave −15.90 dBFS at 6 dB reduction and −15.91 dBFS at 9 dB. The same CPU test reached the delivery gates on FFmpeg 6, 7 and 8.

- **REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED**. Played both finished variants unmuted through the end offline. Capturing nine screenshots during playback reported four and two dropped frames respectively. The one-clock comparison switched between both gestures during playback without interrupting it. Checked all six mixes, offline playback, mute, replay and framing at 320, 375 and 1150 px. The frame filling the screen after a narrower opening still remains visible as a framing change.
- Restored the archive from the actual delivered ZIP. All 56 file checks passed, including all 34 members of the verified private copy. All six films were recovered. The final film matched `df8f8602774b7f0c767b1176e66bc4a0cfba0ae6f67284be880e08d85f9259a6`. The ZIP also includes the first control, the separate NPS source records and a standalone check script.
- **HUMAN_VALIDATION_PENDING**. These are engineering and editorial trials. No family preference, hardware TV or loudspeaker assessment is implied.

```sh
pnpm exec vitest run tests/unit.test.ts tests/agent-intent.test.ts tests/agent-tools.test.ts tests/agent-byok.test.ts tests/proposal-review.test.ts --maxWorkers=1
pnpm exec vitest run tests/integration.test.ts -t 'closing photograph'
pnpm exec playwright test tests/music-bridge.spec.ts tests/quiet-return.spec.ts tests/proposal-review.spec.ts --workers=1
```
