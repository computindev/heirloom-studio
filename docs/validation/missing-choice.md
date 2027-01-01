# Get back to the missing decision

**H86 · First film.** During a 390 px rehearsal with three public-domain photographs and two videos, I filled in the title, duration, soundtrack, mode and consent. The last button stayed dimmed. At that scroll position I could not see the unanswered **Qué incluir** question. The mixed-album path intentionally requires an explicit choice.

The action **Decidir si incluir las fotos** above the unavailable button returns to the first radio button. It focuses the choice without selecting anything or changing consent. Space or an arrow makes the selection. For a folder containing only pictures the action reads **Revisar la selección de fotos** and focuses the existing checkbox. A change of the source selection clears any existing consent. The owner keeps the entered duration, including when returning from the last field. Neither action submits the form.

## Verification

- Both missing-choice cases failed in the initial Chromium run. Run `pnpm exec playwright test tests/reopen-album.spec.ts --workers=1` with the repository's local test setup. All six cases passed after the change, including a replaced photo, empty album, 1,150 files, both media types, arrow keys, Enter, Space, Escape and the accessible description. The reminder disappears when no decision is needed.
- Repeated the licensed five-file trial in a touch browser at 320 × 620, 390 × 844 and 1,130 × 844. Both options were in view after tapping the action. Neither was preselected. The 18 s duration remained unchanged. The existing consent was retained on focus and cleared on selection. No additional simulated provider attempts, browser errors, external requests or horizontal overflow. The rehearsal used local test keys and a replacement transport.
- An empty folder, a missing account or an unavailable soundtrack still need their respective remedies. This does not validate a real phone, assistive hardware or an unassisted family member.
