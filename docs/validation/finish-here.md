# Finishing here after a failed cloud request

**H75 · STORY-007, STORY-009 and JTBD-02.** I have already prepared my footage and sent some of it to Gemini. When analysis or direction fails, I want my first film without another upload, another key or a new project.

## Acceptance contract

Given an automatic project with a failed run, sufficient prepared clips and no edit, export or proposal, Studio offers an explicit permanent switch to local processing. Until the owner chooses, the existing retry remains available. The separate local assembly command still requires a complete index. Shortening a film with insufficient footage remains a separate decision.

The switch must match the current revision and run. An agent, stale tab or unrelated project cannot make the choice. Preserve the selected sources, their order, crop and motion evidence, music, Google Photos provenance, prior costs and late receipts. Keep words from incomplete analysis out of the film's captions, search and private backup. Finish a playable verified movie even if the source folder has moved. Reload, restore fake credentials, retry, refresh and request another cut. An external provider transport must see zero further requests, including from chat and stale clients. Retain the decision in a recovered copy.

**Question to resolve.** Can we reuse the prepared media without reusing text from an unfinished index? A clip can contain a successful audio response and a failed image response. Clearing just the pending errors would make that text eligible for search and captions.

## Decision and scope

The first choice in Studio is **Terminar en este equipo** for a partial index. It explains what changes and asks for confirmation. With a complete index, **Montar en local** still uses the saved Gemini analysis for a single assembly. The owner can instead choose the permanent change. Cancellation of the confirmation has no effect. Cancellation of the queued job after confirmation keeps the choice. There is no command to undo it. A new project has an independent decision.

The `finishHere` owner command uses the same receipt and SQLite transaction as the other editing actions. It constructs a new catalog from the existing editing masters and technical measurements, in the same order, before removing pending errors. All provider descriptions, gestures, text and scores drop out. Withheld words leave timing guards as in a private archive. This can keep speech out of the automatic mix. Listen to the source and select audio explicitly in Montaje when appropriate. The worker can run local voice detection when enabled. It never assumes permission to transcribe again or adapt the music based on a discarded interpretation.

The project uses manual mode with both previous grants off. The permanent `localOnly` flag is independent of the family import rules. Worker updates cannot undo the policy. Analysis and either chat adapter recheck the saved state before transport. A connected editor sees `canFinishHereInStudio` and `localOnly` through the CLI and MCP. Even a write-enabled agent with external permission cannot invoke the choice. An ordinary local retry, refresh and subsequent proposals remain available. The archive retains the flag and Google Photos provenance. An older strict reader may reject copies carrying the new optional field.

Reimport keeps the selected audio stream and withheld speech timings for matching originals. The project saves these choices by source fingerprint before replacing the catalog, including when a reimport is cancelled and retried. Catalog refresh keeps the existing neutral labels for matching clips, so a refresh of the same footage leaves earlier edits available. A full private backup retains the verified editing masters and their withheld speech timings.

## Reproduction

Start with a clean checkout, Node 24, pnpm 11, FFmpeg, FFprobe and Chrome with H.264/AAC playback. Set `PLAYWRIGHT_CHROME_PATH` if Chromium is outside the usual Linux location. No credentials or personal library are needed.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm exec vitest run tests/finish-here.test.ts tests/index-retry.test.ts tests/agent-byok.test.ts tests/agent-tools.test.ts tests/jobs.test.ts tests/ai-signals.test.ts tests/provider.test.ts tests/family-contributions.test.ts tests/finder.test.ts tests/captions.test.ts --maxWorkers=1
pnpm exec playwright test tests/finish-here.spec.ts tests/local.spec.ts -g 'el dueño termina aquí|recupera el primer montaje desde Clips' --workers=1
```

The Playwright test launches Studio and the separate worker with the repository's synthetic transport. The second recording has exactly 117 frames. For that case only, the transport supplies a Spanish test phrase and rejects the image by returning an empty description. The first clip succeeds. The SDK still serializes and validates both responses. No paid call is required.

## Observed on Linux

TypeScript and formatting checks passed, along with 169 tests in the ten Vitest files above and both Chromium journeys.

- **Partial index.** The browser showed one pending clip, three responses, the explicit permanent choice and the Gemini retry. Dismissing confirmation preserved the entire manifest. Reopening Clips and confirming led to a playable version 1. Chromium played it to the end. Gemini and OpenAI were disabled in the Director and the local instruction “Título Verano” produced a reviewable change.
- **Independent media check.** The four-second MP4 had 120 H.264 frames at 1920 × 1080, 30 fps and 48 kHz AAC. SHA-256 was `b3488345df58456000ff95784b060809ffdfed19555e787d3f71aa3b1de6501b` in two runs on this host. FFprobe confirmed the streams. A separate decode and frequency measurement found the 230 Hz bed at 0.308 amplitude and the guarded 600 Hz source at about 0.000001. The footage uses calibration patterns and tones, with simulated Spanish text.
- **Restart.** In a separate trial, stopped the server and worker and launched both again on the same library with mock agent and analysis keys. At 375 px, refreshing the catalog and requesting a different cut preserved the published movie and produced a local proposal. An extra counter at the mocked fetch boundary saw three original attempts and zero additional attempts in the restart trial.
- **Failure and ownership.** The integration test moved the input tree away, cancelled, restored fake keys and retried with a late cost receipt. The 90-frame export passed verification. Search, captions and a verified private copy with text enabled contained no partial words. The recovered project refused remote chat. A deliberately inconsistent worker update with a current lease initially succeeded. The regression now requires rejection. The pre-existing completed-index browser journey still produced its 180-frame film while retaining the original analysis.
- **Reimport and title undo.** A fixture with two audio streams reproduced a cancelled reimport switching back to the default stream and dropping a withheld window. The corrected reimport kept stream 1 and the withheld window. A title-only edition could still be undone after a catalog refresh with the same footage. A full private copy could be recovered and reimported with the same withheld window. No provider requests followed the switch.

**Limits.** This choice governs future AI requests for this project. It cannot recall an in-flight request, erase vendor records or guarantee erasure of old local cache files. Provider usage stays with the source project. The portable format still omits provider billing data. Missing or damaged editing masters may require reconnecting originals. No claim about provider outages, real speech recognition, family comprehension, subjective sound quality or physical devices follows from these tests. HUMAN_VALIDATION_PENDING.

## A mixed album with a withheld voice

1 January 2027 · AUTOMATED_TESTS_PASSED · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · HUMAN_VALIDATION_PENDING

**Question.** Can an owner keep working on a real first film when the image result fails after speech has been returned? Use the second [park collection](distinct-album.md), specifically the NPS records 39.0, v128, v254, 39.3 and 205.0, in that order. Use the original 180 s Walzer tender track from the first project. The 18 s film uses Bloodshot, no title and an isolated library with a local replacement transport. The text and the outage are fictional. At 390 × 844 the five clips were prepared, one image description was empty, and six simulated responses were recorded.

Cancel the local switch. Check that the manifest stays identical. Return through Clips, reload, confirm and watch through the end. Submit a local title proposal. The private transcript disappeared from the current project. The reserved source interval [31, 94) remained. The second shot [43, 146) used the picture but no microphone. The project kept all six usage records and made zero additional provider requests. Source SHA-256 matched for all five media files and the music. The mixed form exposed a separate missed decision at the end of the phone dialog, tracked in H86.

**La orilla.** The export took 23.245 s. Both streams started at zero and ran 18 s. Decoded 540 H.264 frames at 1920 × 1080, 30 fps with unrotated pictures and stereo AAC at 48 kHz. Compared each midpoint against the expected source and inspected 25 frames including all four cuts. The three held groups aligned with the three photographs. No black frames. The soundtrack measured −14.14 LUFS, −2.08 dBTP with no silence over 350 ms. Its waveform aligned with the original music at zero lag (correlation 0.993). The MP4 SHA-256 is `662b7692b84140ac8b259a3f0e51226aeb6485d63e332485a0612a35eec19af8`. Unpacked the separate 13-file owner kit and verified the hashes. Independent Chrome 159 playback offline at normal speed ended with sound on both attempts. The player reported 32/536 dropped frames under load and 3/536 on the quieter repeat.

**Creative observation.** The waiting crowd and the rush of steam read clearly against the quiet sunset and night sky. On the complete listen the piano alone made the public gathering feel distant. This is a safe recovery result. For a screening I prefer the approved park continuation with its own microphone. The next useful decision is letting the owner choose an audible passage outside the withheld interval. A successful recovery cannot determine what a family prefers.

The integrated build passed the 570 unit checks then present, 27 focused integration checks, type checking, changed-file formatting, production build and 23 browser cases using two workers.
