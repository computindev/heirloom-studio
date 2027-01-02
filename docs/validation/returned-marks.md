# Would you keep this moment?

2 January 2027 · H123 · JTBD-03, 05 and 08

A relative can ask to keep an instant in a film without having to describe a shot or learn to edit. The owner can revisit that instant on the exact shared edition. The person watching never has to sign in or share their viewing history.

## Try it

1. On **Vista previa**, download the current film and **Descargar visor familiar**. Use the [offline viewer](visitor-marks.md) with that MP4. Return the small response file manually. Each copy you give someone stays in their possession.
2. In the same finished edition, open **Montaje → Respuesta familiar → Abrir respuesta**. Resolve any edits or pending proposals first. Choose a mark to see the paused frame. **Saltar** is a suggestion. No mark cuts footage.
3. When **Conservar** falls over a photo in the [protected exchange](whole-answer.md), decide whether seeing the original picture would help. **Probar sin la foto** takes out that one photo for its full duration in a draft. It leaves the recording, surrounding cuts and protected words in place. Undo, try another mark or redo. Only **Guardar y exportar** publishes a version locally.
4. Close the section to clear the feedback. A response with no preference and no marks replaces earlier feedback with a withdrawal. It cannot recall a previously shared file or reverse an owner's saved decision.

## Contract

The small response stays in the tab. Studio gets the SHA-256 of the **viewing copy**, including any metadata removal applied on delivery. It independently checks the publication and receipt. A renamed copy with identical bytes works. A checksum binds the bytes but cannot identify the viewer. Matching one revision number, duration or master digest is insufficient.

A point is eligible only on the actual overlap of the visible photo and the protected exchange, measured with half-open frame intervals on the saved timeline. Repeating the source elsewhere, adding handles, a preference alone, an end mark in the audio padding or a skip all leave the action unavailable. The conversion accounts for the microsecond just before an exact browser frame boundary. In a black-to-white calibration clip Chromium displayed frame 123 while reporting 4.099999 s. The visible frame is sought a quarter frame inside its interval.

Before trying an edit, Studio checks the viewing copy again. Replacing the response, closing the section or changing projects invalidates the in-flight action. Receiving feedback does not grant TV, agent or source access. There is no automatic matching to a different film.

## Controlled rehearsal

- In an offline Chromium context at 390 px, the viewer played Yellowstone edition 5 with sound. The fictitious viewer chose **Conservar** at 62.973165 s, preferred another edition and returned a 234-byte file. Then they saved a 165-byte withdrawal. No outside requests were observed.
- At 320 and 1280 px, a mismatched digest was rejected. The right copy opened on movie frame 1889 at 62.975 s, shot 15, source frame 378. Withdrawing cleared the choices. The owner reopened the response, tried the camera through frames [1875, 1940), undid it and redid it. Only that shot changed. The protected response survived.
- Edition 6 played for 5,531 frames, 1920 × 1080, 30 fps, −14.56 LUFS and −1.85 dBTP. Its bytes matched edition 4 while both remained separate versions. The AAC stream matched editions 4 and 5. The silhouette in the photo gave the impression that we knew who spoke. I prefer the camera here. No family has judged the alternatives.
- A clean offline archive restore preserved six versions, the timeline and all 1,188 media and film digests. All 1,338 prior media digests in the test library were unchanged. The restored sixth edition rejected the fifth digest and opened the fourth at the correct frame, with no photo to remove.

| SHA-256 | Evidence |
| --- | --- |
| `b20d669248e441604545ded11e3322fd8555738158b2f0aa5f842b5b9a544729` | Edition 5 |
| `5720b60b737ce5ab08ec53341b7ae1cc075160cecc80c199121ef6e1b90a7371` | Editions 4 and 6 |
| `e79bf7d2b43adce2788923e39d77cf3ce70363f1a7ef3d91e060b1942a509d2f` | Demuxed audio |

## Repeat and limits

Run the repository tests for `screening-response`, `screening-copy` and `tests/whole-answer.spec.ts`. The browser journey uses the actual offline viewer. It also holds a successful copy check while another response withdraws the mark. The editor must remain unchanged.

Automated contracts, licensed media, visual review and listening exercised this workflow. The test used a public park recording and a simulated relative. Physical device transfers, family comprehension and creative preference need human validation. Only the active published edition has the draft action. Older editions can be reviewed directly in the offline viewer.

For an eligible answer, [compare both pictures on the same voice](picture-audition.md) before trying a draft change.
