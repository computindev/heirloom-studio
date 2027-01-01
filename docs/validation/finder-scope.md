# Find a memory in an older project

Finder's library search considers up to 48 recent catalogs and 4,000 clips total. Older projects and later clips can fall outside that scan. The partial coverage message now points to **Buscar en**. Its default is **Todos los proyectos**. Selecting a project keeps the clue ready to submit and searches that project's saved catalog directly. Projects with the same title show their clip count and last edit date, with a number when those details also match.

A project search retains the 4,000-clip scan and 12-result limits. A very large single catalog can still be partially searched. If a project disappears or loses its catalog, Finder asks the owner to choose another project. Switching projects clears prior results and cancels any pending search. The year-note checkbox starts unchecked each time Finder opens. The search stays on the existing non-cacheable local POST, and the handoff to Clips stays in memory.

## Validation

- Reproduced the gap in Chromium with four newer catalogs of 1,150 synthetic clips each. The library-wide search showed partial coverage and missed the old project. Selecting it found the phrase spanning two transcript lines. Clips opened the bounded 1.00–1.77 s excerpt. The route and browser history carried no phrase or excerpt coordinates.
- A separate Chromium case places the same project behind 48 newer catalogs. The project choice still finds the phrase. The mobile case at 375 px checks duplicate-title labels, pending responses across a switch, an unavailable selection and the unchecked notes control.
- All 16 Finder browser cases passed, including protected review, missing media, and bounded playback and replay with generated audio. TypeScript and the 29 focused Finder and Clips unit tests also passed. These tests use synthetic clips. Family usability remains unmeasured.
