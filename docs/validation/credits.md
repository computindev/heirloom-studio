# Reading a name at the end of a film

31 December 2026 · H18 · JTBD-02 and JTBD-06 · [The birthday film](decade.md)

## Decision

A white outline disappeared into the birthday tablecloth on a small screen. A solid rectangular backing took over the photograph. In the selected version white serif letters and a close 66% black backing fade in together, 7.5% above the lower edge. A one-line credit preserved more of the table, with the children’s faces still in view. The photograph stays clear if the owner leaves the credit empty.

The preview and export use [one layout](../../src/credit.ts). The owner can enter 44 characters. The layout estimates Latin letter widths for Noto Serif and DejaVu Serif, prefers whole words and uses up to three lines. The credit lasts at most 138 frames at 30 fps. The last visible picture limits it, even across an insert, a change of source or a jump in source time. A continuous shot split for sound can share that time. Eight-frame fades shorten when there is less room.

## Repeated trial

The replacement test host acquired 18 individually documented public-domain records from Helsinki City Museum via Finna. Seven identified photographs match the records used for the earlier comparison. The remaining eleven were selected again. Only the first seven appear in the films below. All 18 retrieved JPEG checksums match. Retain the original acquisition manifest and the full attribution for any independent use.

A 7.2-second birthday film and two 12-second editions (FFmpeg and Bloodshot) leave the label blank. Three 34-second films close on the [1939 photograph](https://www.finna.fi/Record/hkm.c16391ab-33d3-4920-9110-f9ac09398ab2). The owner supplied “Ilmari Hellström · Helsinki City Museum”. The final image has 180 frames. The text starts at frame 882, more than one second into the photograph, letting us see the faces before we read. The warm domestic baking image in B made the strongest connection to the table for two agent reviewers. C keeps it with direct cuts. Try B and C back to back to see the effect of the dissolves.

| Film | Duration | 1080p frames decoded | Min. midpoint correlation | Integrated loudness | SHA-256 prefix |
| --- | --- | --- | --- | --- | --- |
| Short | 7.2 s | 216 | 0.99998 | −14.65 LUFS | 2de87f214e78 |
| Extended FFmpeg | 12 s | 360 | 0.99998 | −14.26 LUFS | c65f13b5c960 |
| Extended Bloodshot | 12 s | 360 | 0.99998 | −14.26 LUFS | f6f8548fe78f |
| A · Flowers | 34 s | 1,020 | 0.97011 | −14.23 LUFS | c56ac17cc634 |
| B · Baking | 34 s | 1,020 | 0.97011 | −14.23 LUFS | 9e270e68a073 |
| C · Direct | 34 s | 1,020 | 0.97011 | −14.23 LUFS | 081d84d38ce6 |

Every picture midpoint was compared with its indexed source on a 160 × 90 luminance grid. Inspected the three 34-second films at their transitions and closing frames. No black frame with mean luma below 5 or silence at −55 dB for 350 ms. The lowest correlation is the closing picture with type over it. Peak across all films was −1.48 dBTP. A and B share the same AAC packet hash. All six files played to the end offline and recovered from a 101-entry copy of five edits. The browser dropped 5–106 frames per viewing during concurrent work. Treat display performance separately from file integrity.

## Repeatable checks

- Run `pnpm exec vitest run tests/credits.test.ts` with FFmpeg drawtext and a serif font. Tests cover solid black and white, margins, punctuation, timing and render identity. Old verified movies keep their original IDs.
- On synthetic charts at 325 CSS pixels wide the attribution measured 12.19 CSS pixels. At 240 pixels in portrait it wrapped into two lines at 13.11 pixels. A stress string of 44 W letters used two landscape lines and three portrait lines. The Spanish sample includes accents, inverted punctuation, a middle dot and an apostrophe. Earlier and revised geometry were also compared in a separate 216-frame synthetic study.
- A different closing image may have faces low in the frame or too little time to read a long name. The owner can change the closing shot, shorten the text or leave it blank. Physical phones, televisions, other fonts and family readers remain untested.
