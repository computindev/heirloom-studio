# See the smile and read the title

1 January 2027 · H80, H83, H84 · IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · EMULATOR_VERIFIED · HUMAN_VALIDATION_PENDING

## Three checks that changed this design

- A close photograph opened on a smile. The old centered heading cut across it. In Montaje choose **Título abajo, con fondo oscuro**. New titles start there. An old title keeps its treatment, even after clearing and retyping. Try large text, undo, redo and reopen. The paused first frame is readable for editing. During playback the title fades before the first different picture, including an insert. For a short hold the editor warns at less than 1.5 seconds. There is no face tracking. Check the bottom of the photograph before approving.
- While the next cut rendered it was hard to tell which movie was available. In Montaje the link names the actual exported revision. Try changing one word, leaving it in the draft, saving, retrying and reopening Vista previa. The earlier film stays identified until a new publication arrives. A revision number alone is insufficient during a re-export. Keep the caption draft with its original file.
- In the TV browser at 1920 × 1080 the transport covered rows 818–1,018 at 1.44 seconds. On both new films playback now begins with the picture unobstructed. The first [Piano] cue occupies rows 76–139. At 0.7, 1.4, 2.3 and 3.5 seconds the lower picture remained clear. By 6.5 seconds the dialogue was below the picture center. Pause and Tab still reveal controls. I revoked both grants and checked rejection on the receiving side.

## Same edit, different type

Use the [licensed NPS recordings](distinct-album.md) in two separately restored test projects. Starting from revision 6, change only the title placement, export revision 7 and reopen it in a fresh browser. The first script waited for a Resumen heading in Montaje after saving. The follow-up loaded the actual movie, played past one second and verified the artifact against the receipt. Both edit lists were unchanged. The words, closing attribution, recording levels, caption timing and color were retained.

| Film | Length at 30 fps | Title interval, end excluded | Engine and recorded wall time | Integrated level and true peak | Recording checks |
| --- | --- | --- | --- | --- | --- |
| W · Yellowstone · Distintos años | 5,400 frames | 0–120 | FFmpeg 7.1.5 · 83.754 s | −14.80 LUFS · −1.41 dBTP | 7/7 aligned |
| X · Las cinco y siete | 1,260 frames | 0–99 | Bloodshot 0.1.1 · 29.630 s | −14.82 LUFS · −1.49 dBTP | 2/2 aligned |

Both decoded at 1920 × 1080. Checked 190 and 45 source samples including all 37 and eight joins. The held photographs were intentional. No unexpected black frames or silence over 350 ms. Decoded samples matched revision 6 exactly, including zero lag across all nine original recording windows. The AAC stream also matched each revision 5 opening. These are separate comparisons. Revision 5 to 7 changes two photographs as well as type.

- W SHA-256 `f7f288f714aadf815ce2a0b5921e634a5732e3d29e6f301a1e66c7de4a880530`
- X SHA-256 `a366a166a51326b36d4c4c0caf29ce08a718c392542aefb890509571e3477edc`

Independent local Chrome playback reached 180 and 42 seconds at normal speed. Under load W dropped 109 of 5,396 reported frames and waited 38 ms at 63.68 seconds. X dropped two of 1,256. Reopened 22 and 14 Spanish cues respectively. With a 384 px viewport the first expression and title were legible during playback. Native controls or the paused TV transport can still cover the bottom. The TV layout reserves up to four seconds at the start and 4.6 at the end, constrained on short films. It follows the whole cue even for an older gift with no edit list.

### Continuous offline viewing

The separately packaged offline comparison has one playing video per film with a switchable picture. On a second run on a lightly loaded host in an offline Chrome context at normal speed, W dropped two of 5,400 frames and X one of 1,260. Both ended at their full duration. The 26 changes during these 222 seconds produced no extra pause, seek, volume or rate change. The busier first run of this comparison dropped 105 and 34 frames respectively. These measurements describe one browser on this machine. They cannot predict decoding on a phone or TV.

## Reproduction

```sh
pnpm exec vitest run tests/credits.test.ts tests/versions.test.ts tests/agent-intent.test.ts tests/agent-tools.test.ts tests/proposal-review.test.ts --maxWorkers=1
pnpm exec playwright test tests/local.spec.ts --workers=1
pnpm exec playwright test --config tests/tv.config.ts --workers=1
```

Use the edit and TV steps above with an approved photograph and original dialogue. Compare title position, underlying image, sound and timing independently. Verify at least one lower title, one legacy card, a short opening and one changed caption permission. A 1080p browser and keyboard cannot establish distance readability, remote behavior on a physical television or family preference.
