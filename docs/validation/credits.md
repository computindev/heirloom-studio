# Reading the closing credit

H18 · JTBD-02 and JTBD-06 · [The birthday film](decade.md)

## Current treatment

The owner can enter up to 44 characters or leave the credit blank. The editor and export use the same line breaks, insets and timing. A close black backing at 66% opacity sits 7.5% above the lower edge.

In the prior Irma study, the larger single landscape line left the birthday table more visible than a stacked treatment. The children's faces remained clear in both. The museum credit measured 72 film pixels, about 12.2 CSS pixels in a 325-pixel monitor. Portrait used two lines below the photograph, at 59 film pixels or 13.1 CSS pixels in a 240-pixel monitor. The study reused the photographer and museum wording supplied with those two images.

The [shared layout](../../src/credit.ts) estimates Latin letter widths using Noto Serif and DejaVu Serif. It favors whole words and allows three lines in portrait. The 44-W test takes two lines in landscape and three in portrait. A Spanish test includes accents, inverted punctuation, a middle dot and an apostrophe.

The credit can last up to 138 frames (4.6 seconds), with eight-frame fades when time permits. In the 216-frame Irma test the final photograph began at frame 108. The fade began at 116, reached full opacity at 124 and held through 208. This added six frames (0.2 seconds) of full-strength reading time. A change of source, a jump in source time or the end of a photographic insert bounds the available duration. Adjacent pieces of the same continuous recording share it.

The previous host produced 216-frame wide and portrait FFmpeg exports with identical decoded PCM to their earlier versions. Each repeat render reused its prior movie, and both historical movies retained their original digests. Local source and test recovery used the recorded implementation and synthetic charts. The former host's Irma images, screenshots and render receipts are not part of this checkout.

A different closing image can have a low face or too few frames to read a long credit. An editor can change the last shot, shorten the credit or omit it. Actual readers, physical phones and TVs, other serif fonts and archival source records were outside the original checks.

## Initial treatment

The owner can enter a closing credit of up to 44 characters. A white serif on a close black backing protects the letters on light and dark images. Its bottom sits 7.5% above the frame edge. The black backing reaches 66% opacity and fades with the letters. Long names can take two centered lines. A blank field leaves the image clear. The proxy and renderer use the same film coordinates, layout and six-frame fades.

The first study compared the original outline against serif and sans alternatives on two local images sampled from the Irma birthday film. The selected portrait treatment puts the attribution below the photograph. On the study's 325-pixel landscape monitor the museum line was about 10 CSS pixels, and the 44-W stress case was 7.6 CSS pixels on the 240-pixel portrait monitor. This was a Linux browser check. The archived image attribution was supplied with the study. It was not independently verified.

The [credit tests](../../tests/credits.test.ts) render frames on solid white and black, check fades and margins, preserve accents and punctuation and exercise the render key. Existing published movies remain addressable by their original IDs. The host needs FFmpeg drawtext, centered text alignment for multiple lines, and an appropriate Serif font.
