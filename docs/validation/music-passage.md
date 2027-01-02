# Let the reaction come through

H126 · Jobs 03 and 05 · 2 January 2027

IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

An owner may want four seconds of open microphone around a laugh, with the music continuing before and after. Editing the score should leave the pictures, voice and full recording in place. I tried it on the continuous [geyser recording](unheard.md) where two reactions follow one another.

## Try the passage

Open a recording with its microphone on. The sixth edition of *Mientras esperamos* has the music off under both parts of the recording. In a draft, enable music on those parts and choose **Ajuste fino y sonido de la toma → Pausar la música en un fragmento**. Mark the first frame and include the last with **Pausar hasta aquí**. Play the entry and the return with **Escuchar la pausa con contexto**. Review the protected answer before saving.

The stored range is a half-open interval in the original recording. Each technical piece of the same continuous run carries the full range. A trim, move or roll can change the intersection. Neighbors with different pauses keep their own choices. A whole-shot mute takes precedence and leaves the range in the draft. A fully trimmed pause stays outside until the shot includes it again. **Quitar pausa del fragmento** removes that range. A new choice replaces the range for this run. It leaves the microphone switch as it was.

Existing protections take precedence. A partial pause that would put music back under protected speech cannot be exported. An adjacent cut that changes a protected fade also needs review. Earlier editions without that additional fade information keep their prior behavior. Check an older copy before making further changes. A separate proposal and explicit approval are available to [agent clients](../agentes-cli.md).

## What I watched and heard

The two spoken reactions come from one field recording. In both editions it starts at movie frame 120 from source frame 331. A technical boundary falls at 462 in the source. The protected words occupy [361, 435). The original microphone continues to 827. The public-domain recording comes from the US National Park Service and the music uses the local score.

- On a 390 × 844 viewport I tried a pause shorter than the protected answer and checked the refusal. Then I chose frames 142 through 267 in the movie. The resulting source interval [353, 479) lasts 4.2 seconds across the technical boundary. I undid and redid the change, heard the entry with one second of context and checked the return. The monitor measured zero music within the pause including samples at movie frames 144–254, then positive gain by 300.
- I refreshed, recovered the draft and exported it with FFmpeg. The seventh edition has 736 frames at 30 fps, 1920 × 1080, −14.34 LUFS and −1.73 dBTP. Two exports gave SHA-256 `77c97a30a03e787b14fe5138ea584c9b6cc3c48aaffe8c6842de4bf74c03f1ae`. The browser reported no off-device requests.
- Before mastering, all 201,600 samples per channel of the 4.2 s interval matched the long unscored version. After delivery, the 118,400 mono samples at 48 kHz across the protected answer correlated with the recording at 0.9910 with zero measured delay. The minimum correlation within a frame was 0.9998. The gain over the voice still varied from +12.05 to +17.74 dB. Mastering and surrounding music affect the comparison. Across the 736 images reduced to 192 × 108 grayscale, the mean absolute difference from the sixth edition was 0.194 out of 255. The worst frame measured 0.298.
- My preference is still the sixth edition. Hearing wind before the first voice gives the waiting crowd a place in the story. The shorter pause preserves the words, but the nearby chord makes the first one harder to catch. Keep both choices. Asking a listener which words came through remains a separate test.

## Repeat locally

```sh
pnpm exec vitest run tests/music-passage.test.ts tests/kept-moment.test.ts tests/agent-tools.test.ts tests/answer-sound.test.ts --maxWorkers=1
pnpm exec playwright test tests/music-passage.spec.ts tests/kept-moment.spec.ts tests/music-bridge.spec.ts tests/quiet-return.spec.ts --workers=1
```

Run with the supported FFmpeg build and Chromium. Exercise approval, undo, recovery, comparison, edit history and backup before changing the range format. Compare decoded sound as well as the proposed edit. Preview levels are estimates before mastering.

