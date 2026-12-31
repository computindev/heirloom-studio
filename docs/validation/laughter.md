# Keep recorded laughter

A timed audio detection or a transcript annotation such as `(laughs)` or
`[se ríe]` can surface a clip under **Risas**. The search result uses the
whole annotated interval. Listen to the clip to judge the timing and context.

“End with a laugh” can move an existing reaction to the closing shot.
“Find a laugh” can propose a matching recording for the selected shot or
point to one already audible when a replacement is unavailable.
“Keep the original laughter” applies to the selected shot. When a complete
reaction is already audible, the director confirms it without making a draft.

Ordinary speech about laughter, invalid timings, and withheld or sensitive
audio do not support automatic selection. The director respects an existing
protected shot and mix.

On the public-domain showcase project, a read-only local check found the
`(laughs)` annotation at source frames [30, 51) of clip 32. It is in
shot 23 at about 1:34. Moving the shot to the end preserved source frames
[0, 207), the live microphone, and the score pause. The same check
confirmed that adding a photo over this shot is unavailable.

Run `pnpm exec vitest run tests/agent-intent.test.ts tests/clip-search.test.ts tests/kept-moment.test.ts tests/unit.test.ts`.
The fixture check validates edit data. Browser playback and export
listening are separate checks.
