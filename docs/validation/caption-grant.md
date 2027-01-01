# Share a saved translation with one TV

After recovering a compact project, save a translation in Studio’s **Subtítulos locales** editor. In **Gestionar pantallas**, select a paired screen and the recovered export. Open **Revisar la pista local** to read every saved line, its timing and the track language. Check **Incluir esta pista local en la TV** and share the film. Reviewing the track leaves the subtitle choice off. When Studio also supplies captions, choosing one track clears the other.

The TV receives a separate WebVTT file with the approved movie. Its playback controls use the saved language. Later corrections and deletion in Studio leave this grant playable with its original captions until withdrawal or expiry. To replace the track on the same TV, withdraw the film, review the updated translation and grant access again. Withdrawal also removes that screen’s saved playback position.

## Permission and verification

The loopback manager lists the saved generation using an indexed lookup on project, revision, artifact and movie digest. It reads the cue text and verifies the selected movie when the owner opens the review. Polling reads no local cue text and adds no movie hashing. Only screen publication accepts the local generation. The permanent household delivery uses its existing subtitle source.

Publication checks the generation, the movie SHA-256 and the reviewed WebVTT SHA-256. It checks the generation again before returning the prepared grant. A concurrent correction or deletion cancels preparation, discards its files and asks the owner to review again. The receiver gets the approved sidecar through its existing screen permission. Its session contains the display language and subtitle availability. The review, edition coordinates and saved generation stay with the owner.

## Linux acceptance

All four new contract cases failed against the original implementation. The focused unit fixtures exercise opt-in, exact edition identity, altered movie bytes, stale and missing permissions, a language-only change during thumbnail preparation and deletion after publication. The fixture substitutes a small poster for the FFmpeg call to control the race.

The Chromium test uses a restored synthetic film with a damaged archive sidecar and a separate saved English translation. A 360-pixel-wide owner page reviews the lines, shares a film with captions off, withdraws it, then selects the local translation. A second owner process saves a correction while the approved request is in flight. The test reviews the corrected text, grants it, deletes the local track and checks the original grant’s native English text track, exact WebVTT and playback overlay. It also checks denied requests from the receiver origin, an unpaired browser, and the paired browser after withdrawal.

Type checking, all 28 focused unit tests and all three Chromium journeys passed. Run these checks with local FFmpeg, FFprobe and Chromium installed. The browser fixture creates its own disposable Studio library.

```sh
pnpm install --offline --frozen-lockfile
pnpm typecheck
TV_TEST_OWNER_PORT=4381 TV_TEST_PORT=4382 pnpm exec vitest run tests/tv-caption-grant.test.ts tests/tv.test.ts tests/tv-copy.test.ts tests/owner-captions.test.ts --maxWorkers=1
TV_TEST_OWNER_PORT=4371 TV_TEST_PORT=4372 pnpm exec playwright test --config tests/tv.config.ts tests/tv.spec.ts --grep "share one restored cut|review a recovered film's saved|explain a failed caption fetch" --workers=1
```

The full TV file passed all 13 scenarios in 2 minutes 30 seconds, including interrupted delivery and changing the caption choice after a failed fetch. The Chromium tests use separate browser contexts on one Linux host. Physical TV hardware and cross-device LAN playback remain unverified here.

## Second household rehearsal with a restored film

An owner on a 390 px browser opened the saved Spanish translation of the [42-second follow-up](owner-captions.md) and reviewed the exact words before granting it to one receiver. A second grant of the same movie excluded the text. QR and six-digit pairing ran in separate Chromium contexts. The first received 14 cues, the second received none, and neither could fetch the other's film or captions. The phone used for pairing received HTTP 404 for both files. Responses for the authorized track specified `no-store`.

The MP4 SHA-256 was `93697871ecfacac7e3fc0fd41a0b95ffd91df4f540b739e3417ba99e0e738f53`. The restored translation and delivered WebVTT matched `fd9752f998c4b34d1114996ba472866016b508d87595bbc8c15465241bc415ec`. Watching at 1× with sound on showed all 14 cues. Chromium reported 10 dropped frames of 1,260. After withdrawal, the first receiver lost access to both resources in 2.429 s and the second retained its own permission. No external requests or page errors were observed. The clean reproduction used separate browser sessions on a single Linux host. No QR codes, session data or host paths are included here.
