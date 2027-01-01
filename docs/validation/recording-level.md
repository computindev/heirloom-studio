# Hear the people without a jump in volume

A parent likes the conversation around the eruption but finds its entrance too loud. The first word arrives just after the cut. A long fade would lose it. The sound of the whole shot can move down without trimming, isolating or replacing a voice.

## Repeat the edit

1. Use [La espera](rehearsal.md), version E. Restore it in a clean local library. In **Montaje**, compare shot 31 at 0, −6 and −9 dB. Switch to shot 30 and back. Undo twice. Confirm no unsaved edit remains. Repeat on a narrow display.
2. Ask the local Director “Baja el sonido original de la toma 31 en 9 dB”. Compare at frame 4140, alternating the saved cut and the proposed one. The preview control goes from 1 to about 0.3548. Check all 35 source intervals, the photograph over the speaker and every other level.
3. Approve, export and compare the downloaded AAC against E. Reopen the Director and ask “Restaura el nivel original de la toma 31”. Undo or discard the proposal to keep the approved result.

The source is NPS/Neal Herbert, Yellowstone record v186, frames [23,274) in its 30 fps proxy. The shot spans [4097,4348) in the film. The 36 s listening comparison repeats 02:12–02:30 at a fixed playback setting. It uses 720p copies. The numbers below are from the two 1080p masters.

## The failure that changed the mix

In a nine-second calibration film, normalizing the edited mix from scratch nearly canceled a local reduction and boosted a quiet protected recording. A real first attempt also moved passages outside the edit. Retain the loudness envelope and limiter of a reference at 0 dB for the shot controls. The reference includes the current score, pauses, fades, general recording level and all other changes. Send it to the front pair of a temporary four-channel filter. Run the edited stereo pair at −80 dB through the same filter in floating point, then isolate and compensate that pair. Nothing from the front pair is mixed into the saved film.

Check the decoded AAC. Allow up to two constant trim attempts, each within 0.5 dB of the same source PCM. The first can use the midpoint when a preferred headroom target falls outside a narrow feasible interval. If it crosses the opposite limit after AAC encoding, allow one more interior value. Measure the decoded AAC on every attempt. See the [three Director cuts](director-phrases.md). Reject an impossible mix with a recovery instruction. Never relax the −14 ± 1 LUFS or −1 dBTP limits. Hold on to the previous approved film and let the owner try a smaller change. The local protection follows a shot's recording setting, source boundaries, music switch and picture. As in the [original contract](protected-shot.md), explicit film-wide level controls still apply. A later change to another shot can change the envelope if it also changes the timing or score.

## Observations on 1 January 2027

| Comparison at the same time in the film | E → J |
| --- | ---: |
| Entrance relative to the preceding two seconds | +7.19 → −1.72 dB |
| First quarter-second of the crowd | −8.56 dB |
| Inside the exchange | −8.42 dB |
| Level change at the exit | −15.28 → −6.33 dB |
| Before and after the passage | +0.35 to +0.36 dB |
| Measured lag between versions in nine windows | 0 samples |

The result depends on the ratio of music to microphone. −9 dB is a control for the recording alone. Each version contains the same H.264 stream. The 5,400 decoded frames span 180 seconds at 1920 × 1080 and 30 fps. Stereo AAC at 48 kHz measured −14.80 LUFS and −1.52 dBTP. No black-frame or unexpected silence flag. Reviewed 190 sample images including all 37 joins, listened to the whole film and repeated the two entrances side by side. The first words, laughter, wind and birds remain audible. The return to piano still feels abrupt. Try listening with a family before choosing a default.

Independent offline Chromium playback completed unmuted in 180.154 seconds with 49 dropped display frames out of 5,396 reported. The decoded file has no missing frames. This restored project rendered for about 181 seconds on the shared CPU. It did not reuse the old picture during export. SHA-256 of J is `8edf193291ed77286097b77b36147be0f72f5a6eea8e5fff14607334e063330f`.

## Regression contracts

- `pnpm exec vitest run tests/agent-intent.test.ts tests/agent-byok.test.ts` checks sign, allowed amounts, shot identity, a protected take, and a model returning the wrong scope. The provider is simulated.
- `pnpm exec vitest run tests/integration.test.ts tests/moment-film.test.ts --maxWorkers=1` checks stereo channels, the five-millisecond bridge between touching pieces of one recording, impossible edits, the stored error, prior export hash and successful repair.
- `pnpm exec playwright test tests/first-film.spec.ts tests/kept-moment.spec.ts --workers=1` checks the interactive controls. The licensed film comparison above is separate.

An independent FFmpeg 7.1.5 trial also covered short films, a five-cut dry/score mix and a silent edited channel with an audible reference. The silent channel remained digitally silent. In the five-cut test the score moved by at most 0.012 dB. Nine of 50 synthetic cases were rejected, including a gated mix whose measured integrated level went **up** as quiet passages dropped out. Recheck the four-channel filter and limits on a new FFmpeg build. A browser rehearsal cannot establish listening comfort on a family TV.
