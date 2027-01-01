# Keep the editor’s decision when an agent retries

**H35 · Jobs 05 and 12.** An organizer is already considering a proposal. A second client asks to change the same film with the same revision. Preserve the exact proposal, keep the playable edition and tell the client what to review. A retry after a lost response should return the receipt for the original operation.

## What went wrong

A local Director request and a proposal-only connection preserved an outstanding proposal. An independent client then sent a normal `scene` instruction through write-enabled MCP. That request changed both the proposal ID and the proposal source. The organizer had never reviewed the replacement. A pre-flight read would still have left a race.

The CLI and MCP now enter the same guarded SQLite transaction. The transaction checks the original receipt before testing the current revision and proposal. A new agent operation cannot replace the proposal. The two exceptions for a decision are acceptance and discard with the exact ID. Cancellation still requires the active run ID. The owner’s existing Studio workflow retains its explicit editing controls.

## How to repeat the check

Run `pnpm exec vitest run tests/agent-tools.test.ts tests/agent-intent.test.ts tests/agent-byok.test.ts tests/jobs.test.ts tests/versions.test.ts`. The tests launch local CLI and MCP clients and use isolated libraries. The two regression cases failed before the change and passed afterward. They cover hidden labels, unsupported instructions, the current verified file, idempotency and a simultaneous proposal. The [agent guide](../agentes-cli.md#recuperar-una-edición-interrumpida) lists the structured steps. The checks below use an independent copy of a licensed Yellowstone project with a verified 5,453-frame export.

| Action | Observed result |
| --- | --- |
| Read a stale revision | Ask for a fresh project before applying a change. |
| Ask for an undefined change, in chat or via `scene` | Ask the person for clarification. The unsupported scene used to report an unknown effect. |
| Request a four-decibel reduction for shot 25 | Explain the available 0, 6 and 9 dB settings. The agent still needs permission for a different value. |
| Extend shot 35 by eleven seconds, refer to shot 1201 or choose unavailable photograph c99 | Request a revision to the instruction and keep the film. “Extiende” previously failed to parse. |
| Request deduplication without transcript access | Stop at the permission boundary. With the required access a different pass found no supported duplicates. |
| Offer a three-frame trim on shot 9 | Return a proposed command for human review, leaving the saved edit intact. Save it only in the isolated rehearsal library. |
| Send `scene` with write permission while that trim is pending | Return `pending_proposal` with the original ID and ask for a human review. Replaying the identical trim command returned the original receipt. The complete project responses before and after were equal. |

The earlier exchange also used a saved proposal to return from an alternate opening to the preferred cut. The resulting MP4 matched its earlier file byte for byte. In the collision trial, the preserved export’s SHA-256 was independently checked before and after (`4580e97f8a3b…`). A client seeing `verified` on its own has only the recorded verification. `filePresent` is a file availability check. A fresh digest requires a separate verification. Do not retry an unknown write blindly. Refresh the project first.

**Confidence.** Local processes, real licensed material, typed results and one deliberately conflicting edit. No remote model calls or accounts were required. The rehearsal cannot establish that a family understood the explanation or would accept a proposed change.

## A voice at a trim boundary

The first agent proposal for a 42-second film retained original audio from the beginning of a recording through frame 449. A detected exchange continued through frame 558. The owner guard stopped the edit. The agent initially received an unknown result and a request to re-read the unchanged project.

Replaying that exact command against an isolated copy of revision 1 now returns `review_in_studio`, `askHuman: true` and `effect: unchanged`. The stored project is byte-identical. A different command preserving the exchange leaves a reviewable proposal. The current edit, revision and verified MP4 digest remain the same.

The CLI and MCP regression also compares an interrupted phrase with reserved audio. Both receive the same fixed guidance, without the words, source identifiers, timing or classification. A proposal one frame longer than an imported score gets `revise_request` and can be shortened under the existing authorization. Unknown failures retain their previous conservative recovery path.
