# Open an agent handoff in Studio

**H73 · Jobs 03 and 05.** An agent asked for a cut that would interrupt a conversation. The owner followed the handoff to the saved montage. A subsequent safe proposal took the owner directly to the pending comparison. Opening either route left the stored project byte-for-byte equal to its state before navigation.

| Handoff | Owner experience |
| --- | --- |
| Blocked audio request | Studio focuses “Revisar el montaje guardado” above the timeline. Playback starts only when requested. |
| Another proposal is pending | Studio focuses “Propuesta pendiente” for the exact proposal and revision. The saved cut and proposal can be compared there. |
| Discarded, replaced or stale proposal | Studio explains that the review is unavailable and offers a link to the current project. The replacement requires its own handoff. |
| A proposal arrives after the audio handoff | The old saved-edit link shows the unavailable notice instead of leading the owner to a different decision. |

The CLI and MCP return the same optional `recovery.ownerReview`. A fresh `project` read also supplies the current `proposal.ownerReview` when a proposal can be reviewed. The route contains an opaque project ID, a review kind, the edit revision and, for proposals, an opaque proposal ID. It carries no clip, passage, time, source name, speech or credential. A proposal ID identifies the local decision and grants no access. See the [agent guide](../agentes-cli.md#recuperar-una-edición-interrumpida).

## Reproduce locally

Run `pnpm exec vitest run tests/agent-tools.test.ts tests/agent-intent.test.ts` for both agent transports. Run `pnpm exec playwright test tests/owner-handoff.spec.ts --workers=1` for the owner screen.

The transport checks failed before the destinations existed. They compare the complete responses for interrupted and reserved audio, check an unrelated duration rejection, and exercise legacy proposal hashes. In Chromium, a separate click on “Descartar” removed the reviewed proposal. The saved edit, revision and output record survived that decision. Reloading the obsolete link and creating a replacement at the same revision kept the new decision out of the old screen. Disabling the stale-route guard reproduced the wrong screen and failed the browser check. Restoring it passed.

The trial used a synthetic catalog and the existing local mock harness. It observed keyboard focus, playback events, browser requests and stored project records. No rendering, real provider, real family material or hardware listening trial was involved.
