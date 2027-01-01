# A returned film becomes a chapter

IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

A relative sends a recording with a name and a private recollection. After the owner finishes a film from that return, they can bring the edition they just watched to an existing story.

1. Open **Vista previa** on the finished contribution and choose **Añadir este aporte a otra historia**. Choose the destination explicitly. An existing approved sequence shows its chapter count. A project with one verified opening film can also start a sequence.
2. Choose **Revisar en esta historia**. Check the selected edition, title and optional attribution in the ordinary chapter form. The attribution starts empty. The owner can write a name for viewers without copying or changing the family notebook.
3. **Preparar vista previa** creates a private proposal. Play it, then choose **Aprobar capítulo** or **Descartar propuesta**. Approval appends the chosen film. Previous chapters keep their editions and credits.

## When the library changes

The picker requires a current verified publication for the contribution and the destination. It omits the contribution's own project, a story with a pending proposal, and a story that already includes this project. The picker reads publication receipts. Preparing and approving the chapter check those receipts against the movie files.

The receiving form checks the chosen story's version and the selected films' project, revision, movie ID and receipt digest. If the destination entered another review, the owner can return to the contribution or explicitly open that story's chapters. An edition that remains available can still be reviewed when a later export appears. A changed receipt or changed movie bytes cannot substitute another film in the proposal.

Navigation carries the normal destination URL. The choice lives in this tab and is consumed once. Reloading the destination, opening its URL in another tab or returning through browser history gives the ordinary chapter surface. Preparing a preview saves the proposal for a later visit. The family recollection and private credit stay in the contribution's notebook.

## Local exercise

The Chromium exercise imports a generated recording with a family return slip. Studio renders the opening, a colour-bar photograph and the returned recording as separate three-second films. Another tab prepares the second chapter while the contribution's destination picker is open. The stale arrival leaves that proposal for its original reviewer. After approval there, a new handoff fills the existing two-chapter story's form.

At 375 pixels wide the owner can choose the destination, review the edition and leave the credit blank. A dismissed preview leaves the two chapters in place. With a fresh handoff, the owner types a different credit for the third chapter. A second tab then exports a black-and-white revision of the returned film. The first tab shows both editions, keeps the selected colour edition and preserves the typed credit through approval. The original credit and recollection are still visible in Clips. The browser played all three chapters unmuted, contacted only loopback and downloaded the approved contribution byte-for-byte. Each film decoded to 90 pictures at 1920 × 1080 and 30 fps. The source patterns and test tone establish playback order and integrity. Family viewing and physical TV validation remain pending.

| SHA-256 in the exercise                                            | File                                                |
| ------------------------------------------------------------------ | --------------------------------------------------- |
| `722e3ecdc9119775baab075bcd32317a1d747467e15396bd11bb0cee660ad43f` | Submitted recording and accepted original           |
| `91627648a8b12d153893444761b57410868ec463172f2535f5ad050ab7ad5710` | Reviewed colour export and downloaded chapter three |
| `8911b299cbab9ca1c6558dd3746d0c600ae15bde04fb6f9a8fd79e1a0f3eff48` | Later black-and-white export of the contribution    |

Run the tests from the repository root.

```sh
pnpm exec vitest run tests/chapters.test.ts tests/chapter-archive.test.ts tests/family-contributions.test.ts --maxWorkers=1
pnpm exec playwright test tests/returned-chapter.spec.ts --workers=1
```

Playwright saves the destination picker and chapter form screenshots in its test output. The chapter tests also exercise an altered file, a mismatched digest, an unfinished destination, an incompatible publication, and prospective chapters already under review in another story. The earlier exercises cover the invitation and the recovery of an approved sequence. [Family return slips](family-contributions.md) · [Story recovery](chapters.md)

## A real handheld recording

A second reviewer brought [Bird in Lamar Valley](https://commons.wikimedia.org/wiki/File:LamarValley3-10Am140626.webm) by ערן ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) through an invitation in a clean local library. The review slip and opening colour bars were synthetic. The portrait film trims and re-encodes the recording. It keeps the calls and wind, with the test bed muted. The original and imported WebM both hashed to `fadbd869e91eb608719471c37bdcae6e0d12c2a2dea875bb95e2cb3bf50beefa`.

At 390 pixels the owner selected the destination and the second edition. The public attribution started empty. Only the credit written during review travelled to the viewing guide and offline player. A single changed byte blocked approval. Restoring the file enabled approval. Both chapters played with sound in Chromium and the offline reader made zero HTTP requests. The first run needed a longer wait for export. The same project resumed without another upload.

This trial uncovered camera coordinates in the direct chapter download. [The delivery check](location.md) now covers the same approved edition after upgrading. The chapter and project downloads both matched the original family viewing copy byte for byte. All 24 sampled pictures matched and the original compressed sound survived, including the old 7 ms microphone offset. Listening to the 11 seconds revealed a distinct whistle above strong wind. Keep the attribution with the film when sharing it. A standalone MP4 carries neither the viewing guide nor the approved credit.

The returned chapter test now identifies an edition using the path of its download link. A cache parameter used for private viewing must never become part of the saved edition ID. The complete browser exercise passed after this correction. No physical television or family assessment has been conducted.
