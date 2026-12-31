# A question in a twenty-minute recording

31 December 2026 · H19 · STORY-003 and STORY-010

A parent wants to hear a small exchange again before deciding whether to make a film. This is a fictional calibration recording. The viewer's question is “Mamá, ¿y este de aquí?” The reply is “Lo plantamos cuando naciste.” No identity, significance or relationship was inferred by Heirloom.

## Reproduce the decision

1. Use one long recording with sound. Choose an eight-second film, **Cuidar las voces** and **Quiero elegir la historia**. Leave conversation interpretation and the opening title off. The trial used a local generated tender score.
2. Select **Escuchar la voz**. Check the source time and try **Ir a la voz** twice. The audition starts just before the detection and keeps the microphone audible. Switch back to the arrival order and check that no export has started.
3. Choose the voice suggestion and export. Listen from the first sound through the pause after the reply. Compare the result against the recording. Keep the other proposal available until approval.

An isolated, valid detection with room for context can offer an alternative. Withheld audio, ambiguous exchanges, delicate or conflicting interpretations, short clips and unsupported boundaries must not trigger it. Timing alone cannot identify words or rule out private speech. The owner must listen. The single-recording rule does not decide which conversation is most important in a long interview.

## Two cold passes

The source was a 1,200-second, 640 × 360 H.264 test with a changing clock, still garden and synthetic Spanish voices starting at 1,063 and 1,064.6 seconds. Both trials used fresh local libraries, no transcript, no provider, the same fixture bytes and a browser. The source SHA-256 was `7079faad1b54259130bed759c4d7485166669e01b417662a952d64931bdfff60`. Discovery took 191 and 216 seconds after queueing on the shared CPU host. A faster preview for long recordings is still valuable.

The detector found [31889, 31997) on a 30 fps clock, displayed as 17:42 with 3.6 seconds of possible voice. Both exports selected [31823, 32063). The second browser run reached 1063.73 and 1063.75 seconds with the microphone audible and music muted on two consecutive auditions at 390 pixels. The result is one continuous recording with two internal boundaries for mixing. An earlier label counted the same source as three shots.

The first cut opened with two piano notes in 58 frames. They sounded like an interrupted introduction. The second version leaves each outside portion unscored when it is shorter than three seconds. On listening, the bird, both lines and the short wait after the reply were clearer as a single moment. A small tick in the opening is in the source. The improvement is an editorial judgment. Three seconds is a reversible rule for this suggestion, not a universal phrase length.

## Measurements and limits

- Both MP4s have the same compressed video hash. The preferred version is 240 decoded H.264 frames at 1920 × 1080 and 30 fps with stereo 48 kHz AAC. The final SHA-256 is `78360152270fcb1e35140609e63b68a80e8644d9415046ddd3d3bab330b37aaa`.
- The final file measured −14.99 LUFS and −2.02 dBTP. The highest audio correlation was at zero lag in each of the three intervals, with coefficients 0.9977, 0.9973 and 0.9955. Both internal boundaries were inspected. The still is deliberate and the source clock moves at two updates per second. There were no black frames or silence events above 350 ms at the test threshold. This is a timing check, not a lip-sync test.
- Offline Chrome played both files to the end. Its first pass reported 47 dropped frames and two short waits under load. The second reported zero dropped frames. This does not establish a performance difference between mixes.
- Run `pnpm exec vitest run tests/discovery.test.ts` and `pnpm exec playwright test tests/hidden-voice.spec.ts --workers=1`. CI uses a shorter synthetic English clip and local detection. No human preference or physical playback test is claimed.

The garden image and ambience were generated for the experiment. Speech used two voices from Piper es_ES-sharvard-medium and an original script. The model card cites the [Spanish Harvard Corpus](https://datashare.ed.ac.uk/handle/10283/574) under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) and the [associated paper](https://doi.org/10.3109/14992027.2014.907507). Audio was trimmed, mixed and encoded for the fixture. The delivery includes the model card and fixture, with no weights.
