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
These checks validate edit data. Run `pnpm exec vitest run tests/credits.test.ts` to verify old render decisions remain valid unless a quiet ending includes a closing music pause.

## The closing chord

In a local library restored from six previous versions, the Clips filter found the single occurrence in a 53-source catalogue. The browser audition played the 1.00–1.70 s interval with sound. The local director identified shot 23 and moved it to the end only on the next instruction. Its new final position is 173.10–180.00 s. The protected interview and centered photo remained in place. Browser approval produced G and played the last nine seconds without external requests.

Listening to the result revealed a swell before the laugh. The ceiling had been tied to the end of the film, after the beginning of a music pause. Three failed checks exposed a missed gain ramp, a missed agent proposal and stale render reuse. The revised ceiling uses the end of the last scored shot within the closing window, including when several silent shots follow. When the entire closing window is already unscored, the director leaves earlier music alone. Preview, export and comparison use the same boundary. Only the music is faded. Export normalization can move levels across the film.

A local agent saved the same cuts and finish again as H. The MP4 video stream hashes matched. Measurements are RMS in dBFS on decoded mono audio at 48 kHz.

| Interval | G | H |
| --- | ---: | ---: |
| Final scored picture, 169.10–173.10 s | −11.331 | −19.601 |
| Live reaction, 173.10–180.00 s | −22.550 | −19.328 |
| Laugh cue, 174.10–174.80 s | −22.281 | −17.206 |

H has 5,400 decoded frames and integrated loudness of −14.83 LUFS. The marked speech and last live reaction both have zero measured lag against the indexed originals. No black frame or silence longer than 350 ms below −55 dBFS. The reaction is easier to hear at the transition. The cut returns from night to daytime, a deliberate editorial association. The quieter sunset ending remains a valid alternative. A family has yet to compare them.
