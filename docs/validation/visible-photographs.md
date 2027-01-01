# The picture the family saw

H92 · 1 January 2027 · IMPLEMENTED · AUTOMATED_TESTS_PASSED

While testing the watercolor in *Dos Navidades*, independent review found two cases where the film could show different pixels. An upright orange corner of a PNG became a red one. A fully transparent area with red underneath showed black in the photo player and bright red after encoding. The second case could expose something a storyteller never saw.

## Contract before changes

Use synthetic color blocks to compare the approved orientation and opacity with the normalized master, proxy, keyframe and small discovery sample. Retain the source bytes and protect saved edits. Check the prepared narration and its eventual close-up with the same rule. Run ordinary JPEG and multi-stream input controls. Keep any new metadata read bounded and avoid a second full decode. An authorized backup with originals necessarily retains all of those bytes, including transparent layers. This change governs the picture in new films.


## Evidence and decision

Before the change, all three synthetic cases failed, with 20 mismatched checks. Afterward, a separate Chromium/FFmpeg color comparison used the local `tests/still-grid.ts` generator at eight orientations and three opacity levels (0, 128, 255). Chrome decoded each PNG over black. We compared the RGB components at all nine cell centers against raw decoder output after Studio's visibility filter. The maximum absolute difference across 216 cells was zero. This checks visible regions. A compressed frame is not lossless.

```sh
pnpm exec vitest run tests/source.test.ts tests/voice-note.test.ts --maxWorkers=1
```

All four cases passed in one minute here, including the unrelated soundtrack and default audio-stream controls. The album proof samples each encoded artifact, checks search colors, portrait detection and unchanged input hashes. The narration proof reads the corresponding frames of the prepared film before assembling an unrelated restored story.

Keep opaque JPEGs on the camera decoder's existing orientation path. For PNG, use the primary eXIf orientation before IDAT, ignoring thumbnail directories. Inspect at most 512 chunk headers and one metadata block of up to 1 MiB on the staged file. Composite alpha over black before rescaling and before splitting into the movie master, thumbnail, proxy and discovery samples. New imports use a distinct asset identity whenever the visible pixels require processing. Older saved projects retain their existing artifacts and verified exports. Make a fresh project from the original files to apply this to a previously exported film. Inspect transparent or rotated pictures in older renders before sharing.

Metadata behavior in other browsers, animated pictures, professional color-managed displays and unusual edits that leave stale embedded metadata need separate checks. The WebP control on this host ignored the EXIF transform in both decoders. No new WebP orientation convention was applied.
