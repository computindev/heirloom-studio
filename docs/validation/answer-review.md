# The agent proposes a picture, the owner chooses the reply

H122 · STORY-002 and STORY-003 · IMPLEMENTED · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

I wanted the same film as [the fifth hand-edited version](whole-answer.md) with a smaller task for a local agent. Could an agent offer one photo without asking for the words spoken in a recording? Could the owner listen, select the voice and approve both changes together?

## Owner decision

- **[Chat](../director.md#elegir-la-respuesta-al-revisar-una-foto)** offers the extra choice when it can identify a complete answer. The ordinary picture review remains available. The first browser run after wiring the second action left focus behind the closing dialog. Studio now moves focus when the pending proposal has mounted and the dialog has closed.
- **[CLI and MCP](../agentes-cli.md#pedir-a-la-persona-que-elija-la-voz)** accept a request for a saved cut ID alongside a proposal to add, replace or remove exactly one centered photo. The timeline, sound, locks and finish stay in place. The request may be staged even on a clip with no eligible reply. It reveals no list of replies, words or eligibility status. The agent can pass back the [local review link](owner-handoff.md). It cannot submit the private selection through the agent command schema. Write permission continues to include other operations, including discarding. Prefer proposal-only access.
- The owner sees the proposed photo or the photo to remove, can compare it at its actual location, and can try each bounded excerpt. Selection is explicit. Extending the context resets the selection. Changing the proposal invalidates the previous decision and link. No choice, an unavailable answer, an open draft or reviewing the saved side prevents approval. A person can review visually using available captions and times. Playback completion is not a condition of approval.
- Studio checks the proposal ID, revision and catalog again, including audio eligibility in both versions. It carries the full selected interval into the approved edit. A successful approval uses the explicit save path and queues one export. The client can reopen the project if the response is interrupted. Pending selections live only in the current review.

## One film through two routes

I restored the J project from the four-version kit into an isolated library. The local Director command **Pon la foto c89 en la toma 15** produced one photo operation. I added `reviewAnswerFor` using the saved cut ID `0-14`, then submitted with `--propose-only`. A normal acceptance with `--write` returned `pending_proposal`, an unchanged state, and the same review link as the project. No provider, label or transcript permission was used.

The 390 px owner page showed the photographer's silhouette and a 2.2 s insertion. I checked the layout at 320, 390 and 1366 px, selected and cleared an answer by changing context, played the exact source range [361, 435), then compared the same frame across the two versions. The extended option was [331, 462). I heard the wind between the two short phrases. The longer sample also includes other voices. The two project clocks identify the answer at 01:02:12 and the photograph three frames later, at 01:02:15, using minutes, seconds and frames.

I approved the 74-frame reply with the new photo. FFmpeg ran a fresh render with reuse disabled. The fifth edition matched the hand edit's complete edit decision list, finish and MP4 byte for byte. The 5,531-frame movie SHA-256 was `b20d669248e441604545ded11e3322fd8555738158b2f0aa5f842b5b9a544729`. All four earlier films matched their saved receipts. Catalog, usage and editing digests matched the starting project. See [the microphone calibration](answer-sound.md) and [the source and film comparison](whole-answer.md) for the limits of these measurements.

The camera appears to belong to the speaker at first viewing. That impression is unsupported. The [2016 photograph](https://npgallery.nps.gov/AssetDetail/c61f8bf1-abc7-4d1c-81a5-dee0733b8fa3) comes from another visit. I prefer the unillustrated scene for a documentary record. Studio displays a reminder to check that connection. It does not claim an identity or common date. Both sources are public-domain materials credited to the National Park Service and Neal Herbert. The result exercises creative choice and reproducibility. Live BYOK providers, physical phones and family preference remain unverified.

## Reproduce the checks

The generated fixture contains two fictional timed lines and a calibration tone. It exercises the end-to-end decision. Real speech was checked separately in the licensed film above.

```sh
pnpm exec vitest run tests/versions.test.ts tests/agent-tools.test.ts --maxWorkers=1
pnpm exec playwright test tests/answer-review.spec.ts tests/owner-handoff.spec.ts tests/proposal-review.spec.ts tests/whole-answer.spec.ts tests/kept-moment.spec.ts tests/quiet-return.spec.ts --workers=1
pnpm typecheck
```
