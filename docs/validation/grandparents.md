# H33 · Una versión para los abuelos

## Acceptance

- Both brief phrases produce a local draft for comparison, approval and undo.
- Let short standalone stills approach 3½ seconds, within source handles and score capacity. Preserve shot order, protected material, edited boundaries in the current draft, recordings, photographic inserts and musical pauses.
- Where recorded sound and score overlap, use the existing music automation for clearer listening. Respect stronger ducking and the mix of a protected recording.
- Keep the exact title and credit. Fit the type on dark backing in the monitor and rendered picture. Explain a width limit and flag very short reading time. Never infer identities or compose a dedication.
- Repeating a satisfied instruction produces no candidate. Explain changes and review them before saving. Remote scope and semantic privacy remain subject to the local contract.

## Checks

Exercise synthetic and licensed-project decisions, including protected boundaries, full score, text-only and photo-only projects, untouched originals, repeated instructions and picture cache identity.

## Rehearsal

The two initial synthetic intent tests failed against the previous build. They exercise both phrases, a short still, a protected shot, a pending trim, unchanged words, a full imported score, cache identity and a repeated instruction. Further cases cover a protected mixed recording, prior mic reduction, score pauses and an explicit pending mix. Mock HTTP tests for Gemini and OpenAI check that the provider can request this local operation, receives no project labels or transcript and cannot substitute a different edit.

Ran the local planner and proposal validator against the licensed NPS M-project.json snapshot. In its 36 shots, photographs 8, 9, 10 and 11 gained 21, 5, 16 and 2 frames, respectively. The generated score supports the resulting change from 5,409 to 5,453 frames at 30 fps. The proposal changed music attenuation from 18 to 20 dB. Recorded source windows, cutaway choices, score pauses, quiet ending, crop and shot order carried through. A second instruction produced no draft. The source snapshot was only read.

The NPS snapshot contains no title or credit. Synthetic FFmpeg checks exercise both cards on bright 1080p landscape and portrait frames, inspect the rendered pixel bounds and compare the wrapped text with the source. The option applies to existing title and credit cards. Selectable subtitles remain player-controlled. The preview uses the browser's serif font, so exact glyphs may differ from FFmpeg. Music attenuation acts on the mixed recording as a whole, including ambience. Family reviewers can audition the edit before approval.

In Director, choose **Haz una versión para los abuelos**, compare the preview, and use the existing undo or discard action to return to the prior draft. Once approved, the version-history restore operation recovers an earlier saved edit. **Color, fundidos y títulos** includes a separate control for the card treatment.

Independent checks caught a repeated numeric command and an unchanged 58 px portrait credit. A ducking amount supplied in the same request now takes precedence even when it equals the saved value. A credit that already occupies the full width cannot by itself produce a new proposal. Comparison of a size change to a closing credit alone opens at the last shot. A brief closing shot stays on its original boundary. If less than 1½ seconds or two frames per character remain at full strength, the Director suggests a longer closing image or fewer words. The family still needs to assess readability at viewing distance.

Initial verification on the feature branch passed TypeScript compilation and 175 tests across agent intent, mocked BYOK, headless tools, saved-version recovery and rendered credits. No remote model was called.

## Watching the approved film

On 1 January 2027, starting from the preserved version of [the crowd scene](recording-level.md), try the English request in the local CLI. In Studio, add the owner's words “La espera” and “Yellowstone · National Park Service” to the Spanish request. In the comparison, check the opening, the changed photo block and the closing text. Undo once, make the request again and approve. The saved timeline matched the proposal. The 390 px browser showed both lines of the closing card. A second check on the actual movie sampled frames 37 and 5,397. This rehearses the display treatment. No relative or viewing distance is assumed.

| Measured | Revision 12 · Yellowstone-Abuelos.mp4 |
| --- | --- |
| File | 68,965,424 bytes · SHA-256 `4580e97f8a3bded094ef416092dd6f6b771068db6d4e05e373a9715724695da2` |
| Format | 5,453 frames · 181.767 s · H.264 1920 × 1080 at 30 fps · AAC stereo 48 kHz |
| Export | 142.741 s including preparation and checks, FFmpeg 7.1.5 on the development machine |
| Sound | −14.79 LUFS integrated, −1.77 dBTP. The only silence longer than 350 ms was at the tail. Zero measured lag relative to each of 11 audible microphone windows. Two silent windows cannot establish alignment. |
| Picture | Checked 200 decoded frames covering 39 transitions, including inserts. The four lengthened photographs each got 3½ s. No missing view or black flash found. |
| Outside Studio | Chromium played through at normal speed with no network requests. With other work running it reported 212 drops in 5,449 display frames. The quiet repeat ended at 181.872 s elapsed with 15 drops. Display counters measure playback on this host. |
| Recovery | A compact restore lacked originals. Full export stopped until all 53 matching sources were available. Verified 373 files and restored 12 revisions into an isolated library. The edit, finish, source catalog and exported movie digest matched. |

**Editorial assessment.** The title now reads clearly and the birds have room at the end. All four longer holds come early. They add no listening time at the crowd. Compared with the previous interpretation, the laugh is 2.11 dB quieter in the measured passage, the crowd 0.25 dB quieter. I prefer the earlier mix as a general cut and this title treatment for legibility. The piano still returns abruptly after two laughs. Try delaying the return before making a stronger default. No family member has assessed the pace or intelligibility.
