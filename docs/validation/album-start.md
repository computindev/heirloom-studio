# Choosing what goes into a film

A returning owner on a small screen should see what is available, choose photos or videos only and resume choosing a story. The old home card described the requested duration before a film existed. The new card counts the indexed photographs and videos, offers the available stories and shows duration only for an edit. Before indexing, a project without a catalog has no invented zero count. Tiles follow the same rule. A new owner can start with stills, videos or a recording and photographs without an account.

## What changed in the browser

A disposable local album of 1,000 synthetic photos and 150 short videos yielded two suggestions for a three-minute project. From a fresh browser, open **Nuevo proyecto** with Enter and select that folder before making a decision. Select **Incluir fotos y vídeos**, switch to **Usar solo los vídeos**, check both counts and scroll to the final action. Leave with Escape or **Cerrar**. Use the real Studio UI in Chromium with external networking blocked.

| Viewport | First line of folder counts before | After | After leaving the dialog |
| --- | ---: | ---: | --- |
| 320 × 720 | 978 px | 464 px | Nuevo proyecto |
| 390 × 844 | 883 px | 427 px | Nuevo proyecto |
| 1344 × 844 | 745 px | 429 px | Nuevo proyecto |

Positions are rounded CSS pixels from the top of the viewport at zero scroll. Before the change, even the desktop hid part of the decision. The original keyboard sequence focused Close, then lost its target on exit. The file button now receives initial focus. Both decisions fit in the first view, and the title and close control stay visible at the end. A changed source still clears consent. Local music previews request metadata so owners can see sample duration before playback. They stay paused until the owner plays them.

An independent visual check found the old unchecked box ambiguous in a mixed folder. An owner who had made no choice and an owner who explicitly wanted only videos saw the same box. For mixed folders, two radio buttons in **Qué incluir** now start with neither selected unless the browser recognizes a completed import. Arrow keys switch the choice and the counts in both directions. A photo-only folder still has a single **Incluir fotos en la selección** control. Video-only folders need no extra choice. The three widths were rerun with the same library after this change.

The separate `Heirloom-Primer-paso.html` evidence file embeds the before and after captures of six steps at all three widths. An offline Chromium run opened the file at 320 and 1344 px, decoded all 36 captures at each width, checked their dimensions, enlarged a capture and returned with Escape. No external requests, horizontal page overflow or script errors were observed. Screens show the Spanish product. These are emulated dimensions on Linux. Test phone keyboards, native screen readers, real device zoom and household preferences separately.

## Reproduction and scope

Run the following with the repository prerequisites and Chrome configured. The local browser harness uses synthetic service responses.

```sh
pnpm exec playwright test --workers=1 tests/reopen-album.spec.ts tests/first-film.spec.ts tests/local.spec.ts tests/voice-timing.spec.ts tests/family-contributions.spec.ts
```

The three width tests failed on the old version with missing or clipped counts and an unnamed dialog. The first film test reopens a project of five files with a duplicate. It verifies three photos and a video before returning to the same proposals. Another regression opened a clip from the keyboard and failed when the table recreated the button on close. Stable column callbacks now keep the control mounted. The same scenario continues through an edit, export and recovery.

The local-first path keeps explicit choices, voice controls and costs visible. It remains a long form. A real task observation should decide whether to move advanced controls to a second step. The measurements here cover whether a decision is available and retained. They cannot show how confidently a first-time user makes it.
