# Let the piano return after the laugh

In **Montaje → Ajuste fino y sonido de la toma**, select **Escuchar la primera vuelta** to hear the first scored shot after a music pause. Select **Suavizar la vuelta de la música** and replay the entrance at the same listening volume. **Deshacer** restores the previous choice. The editor can listen with either setting before saving.

The Director accepts “Suaviza la vuelta de la música” or “Ease the music back in”. Its comparison opens one second before the first return, or at the beginning of a shorter pause, for a finish-only proposal. Switch between **Versión guardada** and **Propuesta** at the same movie frame. “Recupera la entrada habitual de la música” restores the usual entrance. The Director evaluates the finish after the requested cuts, so a single message can both create a pause and soften the following entrance. A request limited to a particular laugh or voice prompts an explanation of the film-wide setting. The local agent and MCP use the same proposal and approval flow. Their optional finish field is `quietReturn`.

## Listening decision

The fixed-volume listening trial compared the approved mix with several slower entrances over photographs. Variant F retained the existing 18-frame rise after a pause and put a ceiling over the returning piano. In the first second of the photograph after shot 23, the three simulated cuts went from −17.7 to −25.7, −10.4 to −18.3 and −14.6 to −22.7 dBFS RMS. These are excerpts from the original listening experiment. Family preference and the final balance of a particular mastered film require listening.

At 30 fps, the ceiling starts at 40% of the selected music level, holds for 45 frames, then rises to full level over 180 frames on a half cosine. The most recently completed continuous run of **Sin música** starts the clock. Adjacent pauses across act boundaries count as one. An open microphone over a continuing score keeps its established duck. Only an explicit music pause triggers the slower entrance. Picture holds and score playback continue on the original movie clock.

The gain on the bed is the ordinary pause envelope (10 frames down, 18 up) times the lowest of the duck, closing ceiling and return ceiling. The recording keeps its source interval and gain, including through a protected shot. Each rehearsal uses the current edit. The browser applies the return at its movie-frame playhead. For an exposed returning shot with its microphone enabled, the monitor measures the same trimmed stereo WAV and −50 dBFS peak threshold as export before playing either version. A silent recording leaves the score exposed. If the WAV is unavailable or the measurement times out, the monitor labels the mix as approximate and uses its usual open-microphone estimate. The monitor still approximates the short duck attack and release at cut boundaries. FFmpeg evaluates it on the existing 240-sample blocks at 48 kHz. Export measures the actual recording for ducking, applies its existing edge treatments and masters the combined soundtrack. Programme loudness normalization and AAC can change absolute playback levels.

## Regression evidence

The feature starts off. Existing render receipts keep their identities. With the same cuts and other finish settings, explicitly turning the option off, or enabling it on an edit with no returning music, reuses the same audio render key. Turning the option off with only the four default finish fields also checks the verified export from a project that originally had no stored finish. An effective return changes the mix key and preserves picture reuse eligibility. History restores the stored choice through the normal revision proposal.

The initial CPU render retained a gain ratio of 1 at frame 69, where the expected ratio was 0.4. The missing control, gain function, Director/MCP proposal, history decode and cache behavior also failed their contracts. The corrected CPU test renders a 15-second original **Ternura · Walzer** score with synthetic microphone tones through the production mixer. It compares eight five-millisecond stereo PCM blocks to the analytic curve at the filter timestamp, to five decimal places. Four unaffected ranges match sample-for-sample, including the paused recording, an already ducked recording, a silent pause and the quieter ending. Both decoded AAC deliveries pass the existing loudness, peak and timing checks.

Run the focused checks locally with one worker.

```sh
pnpm exec vitest run tests/unit.test.ts tests/agent-intent.test.ts tests/versions.test.ts tests/credits.test.ts tests/agent-tools.test.ts tests/integration.test.ts --maxWorkers=1 -t 'quiet return|volver crea'
pnpm exec playwright test tests/quiet-return.spec.ts --workers=1
pnpm typecheck
```

The browser contract registers a local test project with the bundled piano, a silent stereo recording and its AAC proxy. At the exposed entrance the player reaches 0.32 with the option selected and 0.80 with the saved mix. A separate CPU test distinguishes digital silence from a stereo signal with opposite polarity on the two channels. It checks the editor switch, undo, first-entrance audition, preserved microphone, and saved/proposed playhead and playback gain. The experiment and regression fixtures do not establish preference across unrelated scores or speaker systems.

## Listen to the decoded AAC

In the three-minute rehearsal, mastering the edited mix independently partly reversed the requested change. The first 1.5 seconds of two entrances measured only −3.75 and −4.59 dB relative to the approved C master. A later piano passage rose 1.83 dB. The CPU gain on the isolated score had passed.

For an active return, the mixer now also builds the ordinary music entrance with the same recording, ducking, closing ceiling and pause edges. The two mixes share the ordinary version's loudness envelope and limiter. Only the edited stereo pair is encoded for delivery. The encoder measures decoded AAC and checks any small constant trim against the existing −14 ± 1 LUFS and −1 dBTP limits. Where an editor has set a per-shot recording reduction, its existing reference and stricter acceptance rules take precedence. Such a film can still show some compensation for a changed music return.

A 45-second CPU film with two return passages and a longer stretch of uninterrupted piano exposed a −4.05 dB entrance before this change. The regression checks both 1.5-second entrances between −10 and −6.3 dB after encoding, and checks the live recording, ducked recording and recovered piano within 1 dB of the usual mix. A separate 15-second cut consists largely of returns and a quiet ending. Applying its usual envelope produced −18.34 LUFS with a −2.10 dBTP peak. Reaching even −15 LUFS by constant gain would use 3.34 dB when only 1.10 dB of headroom is available. In this case ordinary mastering of the edited PCM produces the delivery. The test verifies its AAC bytes against that independently encoded fallback. Listen to the contrast in short or densely paused films, where meeting delivery levels can soften it.

## The three-minute listening trial

Two real outdoor exchanges run from frames 135 to 499 and from 1,035 to 1,262 in the same 5,400-frame cut. They come from separate public-domain National Park Service recordings. From a clean restoration of the third revision, the Director proposed only the finish change. Both sides of the comparison played past the end of each voice. The score control showed 0.80 and 0.32 respectively. The operator explicitly approved the fourth cut.

| Decoded stereo at 48 kHz | First exchange | Second exchange |
| --- | ---: | ---: |
| Change during the recording | < 0.001 dB | < 0.001 dB |
| First 1.5 seconds back | −7.950 dB | −7.939 dB |
| Next 6 seconds | −4.373 dB | −2.974 dB |
| Following 3.3 seconds | < 0.001 dB | +0.001 dB |

For each interval, divide the RMS of the new stereo PCM by the original and take 20 times the base-ten logarithm. Use 1,600 stereo samples per movie frame. Correlation in both unscored recordings exceeded 0.99999. Frames 3,800–5,300 differed by −0.001 dB. The restored project used FFmpeg 7.1.5 for its new export. The three earlier renders used Bloodshot 0.1.1. All four files survived a second archive and a new restoration. The third and fourth cuts have identical shot lists. Their separately encoded pictures averaged 0.9927 SSIM across the 5,400 frames, with a minimum of 0.9787.

The approved output measured −14.87 LUFS and −1.78 dBTP. With networking disabled and audio enabled, a separate Chrome player reached 180 seconds in 180.113 seconds, dropping 21 of 5,396 reported display frames. The decoder check counted 5,400 frames. SHA-256 `c3f07f34f3de41bfafb99820e1a4698c8ccba7b461fe10807741894ddf3e20ca`.

In an independent listening pass, the fourth mix preserved the space after the windy second response. The same listeners heard a conspicuous rise across a four-second photograph between footsteps and birds at 01:31.700 and a short bass attack before the next recording at 02:47.500. Neither passage follows a pause. Test them separately. This is agent judgment. Listener preference at home remains unmeasured.
