# A film for another household

## Acceptance contract

**Job.** JTBD 07 and 06, canonical steps 19–22. A parent entrusts one finished edition to relatives. A grandparent can watch it, pause, and later receive another story with the creator's computer turned off. The receiving family controls its own screens.

**Starting point.** The existing TV manager pins a verified Studio export and gives a time-limited private copy to a screen on the creator's host. Its TV service opens the Studio jobs database at startup. A portable Studio project includes editing data that a viewing household does not need.

| Scenario | Observable contract |
| --- | --- |
| Prepare a gift without a sender-side TV | From the existing local manager choose one exact verified edition, display title, quality, cover, chapters and optional pinned captions. Confirm permanent custody and receive a new handoff folder. Changing another draft does not change the bytes. |
| Deliver only what was chosen | The versioned manifest and file inventory cover only the viewing MP4, selected JPEGs and optional WebVTT. The MP4 contains the selected picture and sound. The handoff contains no project or artifact identifiers, original source files, transcript, permissions, session information or private file paths. An ordinary player can open the film. |
| Receive with the creator offline | Stop the source. Launch the receiving service with a separate writable home and its own receiving folder, optionally on read-only storage. No Studio workspace, jobs database, network service or account is needed. Moving or renaming the package folder retains its identity. |
| Admit only the intended edition | Pair a receiver. It starts empty. An explicit local grant names the edition, screen and duration. A partial package, extra media or document, unsupported format, link, changed manifest or corrupted asset cannot become a grant. Refusing one package leaves valid films and prior progress intact. |
| Return another day | Play, pause and restart the destination service. The same receiver resumes the original film. A second arrival can be granted to that paired screen while it keeps the first film's position. A different screen has its own collection. |
| End access on this TV | Withdrawing the playing edition interrupts playback and blocks later range, cover and caption requests. Expiry has the same effect on the expired grant. The entrusted copy on the receiving shelf remains available to its owner. |

**Dependencies and evidence.** Reuse the verified-export selection and rendition pipeline, local TV pairing, per-screen copies and progress store. Exercise the normal manager and receiver in independent browser contexts and separate service processes. Inspect delivered files and the destination filesystem. Use bounded file-validation and clock-controlled permission tests for failure and expiry. Record browser, physical-hardware and family testing separately.

## Reproduce the handoff

Run `pnpm test:tv` from a checkout with installed dependencies, Node 24, FFmpeg and an H.264-capable Chromium. The independent household scenario is `tests/tv-household.spec.ts`. Set `TV_HOUSEHOLD_TEST_PORT` to the first of four available loopback ports, default 3250–3253. Set `TV_PROOF_DIR` to a private directory to capture the selected edition, arrival and receiving manager with two films. See the [household setup and retention guide](../architecture/television.md).

## Controlled results

**Environment.** Node 24.22.3, FFmpeg 7.1.5 and Chromium 156 on Linux. Two independent Node services used separate local roots on the same machine. The source fixture rendered 15-second, 480 × 270 H.264/AAC test films. It stopped and removed its entire Studio library before the receiving process started. The recipient ran with both media binary paths set to nonexistent files.

| Evidence | Observation |
| --- | --- |
| Consent and version selection | On the source, no TV was paired. Switching from a checked edition cleared consent, the old title and chapter choices. Completing a gift and choosing another edition left exactly one title and cover form. The tests reproduced a duplicate-form defect and a preview cancellation race before the fixes. |
| Original-quality handoff | The selected historical edition supplied the displayed name, three chapter images and the pinned English cue. The delivered MP4 retained the source's encoded video and audio packet hashes. Fixture-only MP4 tags were absent. Inventory digests and byte counts matched the contents. |
| Lightweight handoff | A second edition produced one 720p-capped MP4 at its native 480 × 270 dimensions, its one approved cover and the manifest. Captions and other chapter stills were absent. |
| Arrival and pairing | The recipient accepted a renamed package with read-only file permissions. A new screen started empty. After a local grant, the receiver decoded video and showed the selected English cue. A separate browser context received HTTP 404 for the film. |
| Restart and another delivery | The receiver paused at six seconds. Its service stopped, the shelf was disconnected and the service started again using the same writable home. The manager showed the disconnected drive. The same TV resumed within half a second. A second package then arrived and received a separate grant. Its arrival preserved the first film's checkpoint. |
| Withdrawal and corruption | Withdrawing the second film during playback removed the player and denied the old movie URL. The first film remained playable. Changing bytes in the second MP4 while preserving its length prevented a new grant and left the first film intact. Removing the selected TV in another manager cleared the destination selector. The other paired TV stayed empty. |
| Independent storage | The receiving home contained only its private TV state when using an external shelf. A separate startup check created the default **Películas recibidas** folder. Both runs left the configured Studio workspace and imports directories absent. |

The file-level tests exercise duplicate identities, unsupported formats, invalid chapter and file choices, incomplete folders, links, ignored desktop bookkeeping, a changed pinned manifest, hash mismatch and cancellation. A clock-controlled stream test keeps a range open and verifies interruption on both withdrawal and expiry. The existing TV browser checks cover remote keys, saving progress, other paired screens, guest sessions, individual captions and recovery after a stalled connection.

**Visual inspection.** The source manager showed all three candidate frames beside their chapter names, the selected quality and a separate permanent-delivery confirmation. The receiving manager showed the film title, edition, duration, size, caption language and a pairing action before the first screen was authorized. The TV used the existing cover and player after authorization. The complete journey also passed at a 390 × 844 browser viewport. A narrow-screen inspection identified an opt-in checkbox that shrank beside its long label. The checkbox and cover radios now retain their width.

**Pending field validation.** Separate physical hosts, a living-room TV and remote, a physically removable drive, and a family member completing first-time setup unaided. This browser trial used a renamed directory to disconnect the shelf. The initial receiving installation and the private handoff remain hands-on steps.
