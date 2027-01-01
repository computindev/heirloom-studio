# A film for another household

## Acceptance contract

**Job.** JTBD 07 and 06, canonical steps 19–22. A parent entrusts one finished edition to relatives. A grandparent can watch it, pause, and later receive another story with the creator's computer turned off. The receiving family controls its own screens.

**Starting point.** The existing TV manager pins a verified Studio export and gives a time-limited private copy to a screen on the creator's host. Its TV service opens the Studio jobs database at startup. A portable Studio project includes editing data that a viewing household does not need.

| Scenario | Observable contract |
| --- | --- |
| Prepare a gift without a sender-side TV | From the existing local manager choose one exact verified edition, display title, quality, cover, chapters and optional pinned captions. Confirm permanent custody and receive a new handoff folder. Changing another draft does not change the bytes. |
| Deliver only what was chosen | The versioned manifest and file inventory cover only the viewing MP4, selected JPEGs and optional WebVTT. The MP4 contains the selected picture and sound. The handoff contains no project or artifact identifiers, original source files, transcript, permissions, session information or private file paths. An ordinary player can open the film. |
| Receive with the creator offline | Stop the source. Launch the receiving service with a separate writable home and its own receiving folder, optionally on read-only storage. No Studio workspace, jobs database, network service or account is needed. Moving or renaming the package folder retains its identity. |
| Admit only the intended edition | Pair a receiver. It starts empty. An explicit local grant names the edition, screen and duration. A partial package, extra file, unsupported format, link, changed manifest or corrupted asset cannot become a grant. Refusing one package leaves valid films and prior progress intact. |
| Return another day | Play, pause and restart the destination service. The same receiver resumes the original film. A second arrival can be granted to that paired screen while it keeps the first film's position. A different screen has its own collection. |
| End access on this TV | Withdrawing the playing edition interrupts playback and blocks later range, cover and caption requests. Expiry has the same effect on the expired grant. The entrusted copy on the receiving shelf remains available to its owner. |

**Dependencies and evidence.** Reuse the verified-export selection and rendition pipeline, local TV pairing, per-screen copies and progress store. Exercise the normal manager and receiver in independent browser contexts and separate service processes. Inspect delivered files and the destination filesystem. Use bounded file-validation and clock-controlled permission tests for failure and expiry. Record browser, physical-hardware and family testing separately.
