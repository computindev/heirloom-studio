# Heirloom TV on a household network

**Outcome.** A family member can open the TV browser, start an approved film with OK, jump to a chapter and resume later. The family member needs neither a Studio account nor an active phone connection. This is the browser implementation for [the living-room roadmap](../roadmap-tv.md), covering STORY-005 and the device permissions in STORY-009.

## Start a screening

1. Use Node 24, the repository's installed pnpm dependencies and FFmpeg. From the Studio directory run `pnpm tv` in a separate terminal with Studio's `WORKSPACE_ROOT`. Keep that terminal open and the source computer awake. The Studio browser and worker can close once the film has been exported.
2. In Studio open **Vista previa → Ver en TV → Gestionar pantallas**. If the manager is stopped, start it and choose **Volver a comprobar**. Studio checks the loopback listener without sending project details. To choose an older film, use **Comparar con otra exportación** and open **Gestionar pantallas** beside the selected film. The link carries `#<projectId>/<revision>/<artifactId>` in its fragment and preselects only that exact export. Legacy links without an artifact ID work only when the version has one match. Opening a link grants nothing. You can also open [Gestionar pantallas](http://127.0.0.1:3220/) directly and choose the export yourself.
3. Open [Heirloom TV](http://localhost:3221/) in a modern browser with cookies, H.264 and AAC support. By default this is a same-computer session, suitable for HDMI. Use the six digits on screen. A phone can use the QR link when the private network option below is enabled.
4. In the manager, choose **Vincular TV**. Enter the code or choose the QR request. Match the number against the TV, name the screen and choose **Autorizar pantalla**. New screens start empty. Use a separate browser profile on a shared computer to simulate another TV.
5. Choose the screen, the exact Studio export and its lifetime. Edit the title. **Portada y capítulos** previews one still per act and lets the owner select a cover and name each chapter. An alternate export without a matching timeline has a single cover and no chapter controls. Subtitles, when available, require an explicit choice for each export. Choose **Compartir** to make a private playback copy.
6. Use **Retirar** to withdraw a single film or **Desvincular pantalla** to remove every permission on that device. Both actions remain available while a copy is being prepared. The service checks the current permissions again before committing the copy. Revocation cannot take back bytes someone has already saved outside Heirloom.

If you override `TV_OWNER_PORT`, set it to the same value for Studio and `pnpm tv` and restart both processes. Set `TV_PORT` for the receiver only. Use separate ports from 1024 through 65535. The terminal prints both addresses. When Studio cannot find the requested version, check that both processes use the same workspace and the export has a verified MP4.

### A TV with its own browser

The optional listener requires a specific RFC 1918 IPv4 address assigned to this computer and a certificate trusted by the intended TV and phone, with a matching IP subject alternative name. Set `TV_LAN_IPV4`, `TV_CERT` and `TV_KEY` to that address and the certificate and key file paths. Start `pnpm tv` and open the printed HTTPS URL on the TV. Keep the key private. Leave the receiver on loopback if trusted TLS is unavailable. Do not forward a port or publish the service on the internet.

The manager stays on IPv4 loopback. The LAN listener rejects non-private source addresses and uses HTTPS. The local OS account and processes on the source computer are trusted. There is no separate administrator password. Do not run the manager on an untrusted multi-user host.

### Controls

| Screen     | Remote                                                                                                               |
| ---------- | -------------------------------------------------------------------------------------------------------------------- |
| Cover      | OK starts or resumes. Right selects restart or the collection when available. Up opens the screen menu via OK.       |
| Chapters   | Down from Play, Left or Right to choose, OK to start at the saved edit boundary.                                     |
| Playback   | OK toggles pause. Left and Right seek ten seconds. Up toggles approved subtitles. Down or Back returns to the cover. |
| Collection | Up and Down move through authorized versions. OK opens one. Back returns without playback.                           |
| Ending     | Replay, choose another film if available, or finish. Sound never starts automatically.                               |

During playback, Tab or Shift+Tab reveals the controls and focuses the first or last button. Controls stay visible while focused. Select, Enter and Space activate the focused button. Escape, Backspace, browser Back and common TV Back key codes are supported.

Back on the cover hides the artwork. The neutral screen survives a reconnect, tab switch or reload until someone chooses **Volver a Heirloom**. For guests, Back on the cover or **Salir** immediately hides the film and stops lease renewal. If the TV cannot confirm that access ended, reconnect and choose **Reintentar**, or revoke the screen in the manager.

## Decisions and boundaries

- **Separate clients and listeners.** The two React bundles are compiled in memory by Vite. Each listener serves only its own output. The receiver has no Studio routes, filesystem mount, source tree, dev server, model credentials or Google Photos access. The manager uses TanStack Query. Control requests require the configured host, exact origin, JSON POST and a validated schema. Responses are same-origin and marked private, no-store.
- **Pairing is an invitation to approve.** A five-minute single-use challenge belongs to one server-generated browser secret. Scanning the QR submits a request through a URL fragment. The phone cannot approve a screen or read its library. Successful approval consumes the challenge. The receiver stores a path-scoped HttpOnly SameSite=Strict cookie, also Secure on HTTPS. The service stores only its digest. Profiles are per browser, so people sharing one browser share its permissions and position.
- **Fixed revisions.** The manager matches project, revision, movie ID and SHA-256. It reads current and historical outputs, the local publication table when available, and every restored v1 movie. It keeps distinct revisions even if they use identical bytes. Matching checkpoints supply act boundaries and title. A separately retained publication with no matching edit has a single midpoint cover. The service verifies the private playback copy before committing access. Each new grant starts with fresh progress. Changes in Studio do not withdraw an independent TV copy.
- **Caption consent.** A restored film uses only its own saved WebVTT, with the hash recorded at recovery. Missing pins disable subtitle sharing. The service never synthesizes omitted archive captions from a transcript. For local editions it generates filtered WebVTT from the matching edit. The manager submits the selected caption digest only on opt-in. A stale selection or a modified sidecar fails that publication and removes the temporary copy. The receiver gets no project ID, artifact ID, hashes, SRT, transcript, source media or portable project files.
- **Minimal media.** Only a random publication ID, display metadata, act starts, selected stills, optional filtered WebVTT and the verified playback MP4 reach a TV. When chapters are available, the three thumbnails come from the midpoint of each act in that MP4. The owner preview uses temporary local JPEGs. Playback accepts single byte ranges and HEAD. No background download, adaptive renditions, autoplay or external delivery service is involved.
- **Expiry and interruption.** Regular devices expire after 365 days. Grants last 1, 7 or 30 days, capped by the device lifetime. Guests expire after two hours at most, on exit, on host restart or after 20 seconds without revalidation. The service checks each media and progress request, interrupts open streams on withdrawal and checks expiry every second. The client revalidates about every 2.2 seconds with a 4.5-second timeout, drops the player and artwork on disconnect or hiding the page, and waits for deliberate playback on return.
- **Resume.** Progress uses frames. The player combines frequent seeks and flushes the latest position on pause, Back, page exit and completion. An ordered update can move the position backwards. The service ignores delayed earlier writes and duplicate retries. A failed update is retried with backoff while the page remains open. Revalidation removes pending updates for withdrawn films. Closing the browser before acknowledgement can lose the last unsaved interval.

### Retention and recovery

`WORKSPACE_ROOT/.television/` contains a separate SQLite database with a versioned permission document and a private directory per grant. Budget up to one MP4 plus stills per screen and version. Removing a grant deletes its position and media copy. Startup clears stale guest permissions, expired grants and orphaned publication directories. Only one authority can open the access database at a time.

Studio projects and originals remain independent. Keep the TV store out of portable project exports and public folders. To recover after a damaged permission store, stop the TV process, isolate the entire `.television` directory privately, start the service with an empty TV store and pair again. Restoring an older permission database could restore withdrawn access. Dispose of obsolete private copies according to the owner's backup policy.

### Rehearse a recovered screening

Use a new destination and an archive you have permission to show. With Node 24, the dependencies and FFmpeg installed, run the following from the project root. For an existing clean restoration, start with the final command.

```sh
archive="/path/to/approved-copy"
recovery="/path/to/new-recovery"
pnpm archive verify "$archive"
pnpm archive restore "$archive" "$recovery"
WORKSPACE_ROOT="$recovery/workspace" IMPORT_ROOT="$recovery/imports" TV_LAN_IPV4="" TV_OWNER_PORT=42550 TV_PORT=42551 pnpm tv
```

Open `http://127.0.0.1:42550/` in the owner's browser and `http://localhost:42551/` in a separate browser profile. Confirm a newly paired screen is empty. Approve one older edition, check any saved subtitles against that edition, then play and resume. Approve a second edition separately and withdraw the first while it is playing. Confirm that only the second remains, then unlink the screen. Stop the terminal process with Ctrl+C. The Mac distribution includes the TV script and this guide. From the extracted Studio version with dependencies installed, `node --import tsx scripts/tv.ts` also starts the service using the same workspace settings.

## Validation and remaining work

Run `pnpm test:tv` for isolated Vitest and Playwright checks. The test host uses temporary Studio data and loopback ports 3240 and 3241. To isolate a second run, set `TV_TEST_OWNER_PORT` and `TV_TEST_PORT`. Set `TV_PROOF_DIR` to a private directory for screenshots and `TV_BENCHMARK=1` for 20 additional starts. These checks use generated 15-second, 480 × 270, 30 fps H.264/AAC clips with a test tone and a scripted cue. Each output passes Studio's technical verifier before use. The suite also modifies a copy after verification to exercise rejection.

- **Implemented and browser tested.** QR request and six-digit flows, separate browser contexts, opt-in captions, D-pad playback and seeking, persistence, guest exit, post-roll replay, interruption, private delivery of an older verified cut after a failed edit, withdrawal and revocation. Server tests exercise expiry with a controlled clock and stop a held HTTP range. The QR graphic was also decoded from a synthetic Chromium screenshot with an independent software decoder.
- **Loopback measurements.** On Linux with Node 24.22.3, FFmpeg 7.1.5 and headless Chromium 156 at 1920 × 1080, all 20 starts reported a decoded frame in 125–545 ms (median 142.5 ms). Timing includes Playwright input and polling. Resuming after a reload at 5.599 s differed by 0.021 s. Withdrawal followed by starting a different permitted film took 0.754 s. Revocation returned a playing screen to pairing in 2.545 s. These are observations from one synthetic run.
- **Observed and corrected.** The first arriving film initially lacked keyboard focus. A decoded subtitle initially appeared under the pause bar. Browser assertions now verify Play focus and visible subtitle placement above the transport controls. Further regressions exercise access changes during delayed publication, Tab navigation during playback, rest across reconnection, a lost guest exit acknowledgement and a delayed progress update after a backwards seek.
- **Follow-up checks.** TypeScript, 11 TV unit tests and six Chromium scenarios passed on generated data. A separate Studio check at 390 × 844 verified the stopped-service instructions, retry with a custom owner port, the exact project and revision in the link, and the manager's warning when that revision is unavailable.
- **Archive regression coverage.** A synthetic v1 package reuses one verified test film across four revisions and a same-revision alternate ID. The browser scenario removes the package after recovery, opts into a historical WebVTT that differs from the transcript, checks omitted and modified captions, and withdraws one publication while others remain playable. This is a playback test. The unused editing assets are placeholders. The separate archive suite exercises actual editing masters and re-export. A local database test verifies that only matching approved publication records survive eviction from recent history.
- **Pending.** Physical TV, remote and phone tests, LAN TLS interoperability, 100 Mbps household timing, end-to-end audio sync and listening, viewing at three metres and a family pilot. Browser simulation supplies no physical or human evidence.

For a compatible Mac, Studio's existing AirPlay or HDMI path remains available. Native tvOS, Android/Google TV, Google Cast, Fire TV, Samsung and LG need device-specific playback and remote tests before claiming support. Prefer a native client using the same approval boundary where TV browser codecs, cookies or remote events are insufficient. Revisit adaptive streaming if measured household buffering warrants more renditions and storage. Off-site streaming and viewing with the host asleep would require a separately consented, encrypted delivery design with independent expiry and revocation tests.
