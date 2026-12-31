# One child, two birthdays and a decade of photographs

31 December 2026 · STORY-004 and 010 · [How to repeat the workflow](../product/rediscovery.md).

**Question.** Can someone find a recurring birthday in a box of scans, hear the proposed film before committing and preserve their previous work after a move?

## Source and rights

The 18 JPEGs come from Helsinki City Museum via Finna, each marked [Public Domain Mark 1.0](https://creativecommons.org/publicdomain/mark/1.0/). The evidence package retains item records, individual credits, file fingerprints and the reason for each reported year. The material is for editorial evaluation. Public-domain status establishes no approval by the people depicted, their relatives or the institution. No marketing rights are assumed. None of the family's private media, user accounts or paid services were used.

All seven photographs shown across the exports are by Ilmari Hellström, Helsinki City Museum. The museum does not name the photographer of a different, unused image. Keep credits at item level.

| Time in the longer film | Documented year | Source |
| --- | --- | --- |
| 0 s | 1930 | [The sled](https://www.finna.fi/Record/hkm.212ee640-3466-4900-bac8-81445a47c9ad) |
| 5 s | 1931 | [Grandmother opens a book](https://www.finna.fi/Record/hkm.3e675b3e-ccc4-443f-83fc-beb65d3f4910) |
| 11 s | 1934 | [Birthday with friends](https://www.finna.fi/Record/hkm.dc5e6404-bb5a-4831-ac36-3a37560e5780) |
| 17 s | 1937 | [Daisies in A](https://www.finna.fi/Record/hkm.24cc34d7-1717-48b9-898c-b0978dc32a80) or [baking in B and C](https://www.finna.fi/Record/hkm.2c372874-518b-4472-9ecb-cf2cc8ea32b6) |
| 22 s | 1938 | [Skiing together](https://www.finna.fi/Record/hkm.39d997bd-9775-435c-96e8-48764a22b005) |
| 28 s | 1939 | [Birthday with classmates](https://www.finna.fi/Record/hkm.c16391ab-33d3-4920-9110-f9ac09398ab2) |

## Measured trial

1. In a fresh local library a browser indexed 18 distinct files in about 24 seconds. A manual project offered two arrangements. No original camera dates were available. We used the recorded year of each photograph and curator descriptions in a reviewed v1 notebook keyed by SHA-256. One record gives a range of 1937–38. Marking it approximate prevented a false single year. Two birthday records five years apart produced a possible tradition. Their labels came from the reviewed notes. No identity inference was performed.
2. The Home card appeared after opting in. Opening it retired the card and the connection remained available in Clips. A first-film approval made the 7.2 s cut below. At 390 pixels we compared the saved version with a six-second hold on each image. The proposed 12 s recording continued past the former endpoint. All 25 active interior samples showed a running score. The largest sampled position difference was 124 ms. Playback started after about 2.44 s including cold startup. The browser WAV and worker WAV both hashed to `b2f10f7c6b70abebc628b1e39ffd9e4b9af2f728952ce9c2b634f14aee883e69`. Mastering takes place during export.
3. We recovered two independent compact backups with the original imports disconnected and outbound requests blocked in the application process. Both retained two edits and three movies. The default recovery had zero notes. The explicit recovery had 18, Home off, no dismissals and no opened ideas. Neither exposed private evidence to the agent even with labels and transcripts enabled.
4. Using the second recovery, a local agent submitted three explicit edits with checked revisions. A established the six-photo sequence. B varied only the fourth selection. C kept B’s photos and changed the two transitions to direct cuts. Neither the longer selection nor the sequencing was generated automatically. All three older MP4s remained unchanged. A second export, verification and recovery retained five edits, six MP4s and the 18 opted-in notes in a fresh offline library. The package contains 101 checked files. Preserve the original photographs separately.

| Cut | Seconds | Frames | Render time in s | LUFS / dBTP | Browser drops at 1× |
| --- | ---: | ---: | ---: | ---: | ---: |
| Birthday | 7.2 | 216 | 21.96 | −14.65 / −1.48 | 36 |
| Birthday extended | 12 | 360 | 20.22 | −14.26 / −2.07 | 50 |
| Same edit via Bloodshot 0.1.1 | 12 | 360 | 22.40 | −14.26 / −2.07 | 16 |
| Decade A | 34 | 1,020 | 54.78 | −14.23 / −1.98 | 65 |
| Decade B | 34 | 1,020 | 30.38 | −14.23 / −1.98 | 58 |
| Decade C | 34 | 1,020 | 25.37 | −14.23 / −1.98 | 77 |

The two render paths used FFmpeg, with Bloodshot's FFmpeg backend for its row. Timing includes a shared Linux runner under changing load and different amounts of reuse. Use these times only to interpret this playback trial.

Each MP4 decoded to 1080p H.264 at 30 fps with AAC sound. An independent offline Chromium player completed all six. One wait occurred in the extended FFmpeg pair. Browser drops remain a real limitation. We compared every decoded frame at 160 × 90 against the lossless source stills, measured each join and checked the expected dwell lengths. The closest photo matched the edit everywhere except frame 660 in each of A and B, at the midpoint of an intended blend. C matched in all 1,020 frames. No unexpected black or held image was found. The soundtrack cross-correlated with the generated audio at zero sample offset at 48 kHz in all six. No unexpected 100 ms near-silent intervals appeared. Still photographs intentionally hold. A generic freeze detector would misclassify this material.

## Editorial review

The short pair gives an immediate comparison. Six seconds leaves time to see the other children at the table. The longer sequence returns to the snow, then to the table, while the piano tails off. An independent visual reviewer noticed a double exposure at the book and the birthday. In my judgment the clean cut is easier to read. The switch from the table to flour and dough links everyday gestures. There is no evidence that the baking was for a birthday. The independent review covered pictures, while the listening pass covered the original 34 s score. Both results are agent assessments.

The credit is small over the light tablecloth. Without the notebook, a viewer may miss the five-year gap. Test a clearer credit and explicit, owner-selected dates outside the private notebook before assuming the family wants them on screen. A phone, a real TV and a family audience remain unverified. No emotional or replay claim follows from this experiment.

## Decision

Keep dates and private story evidence separate from edit commands. Reusing a scan timestamp or writing captions automatically would turn uncertainty into a public assertion. Ordinary approved cuts make both engines, history, export and recovery usable without exposing the notes. The tradeoff is extra context work for the owner. Revisit if people ask to add a reviewed date to the film.

Keep the original photo catalog intact. A separate long rendition avoids stretching video, rewriting old receipts or enlarging every proxy. The optional hold can be removed from new proposals while retaining support for saved edits. Local preview and export share the original composition so changing duration no longer leaves silence in the audition. The browser pays for a temporary WAV only on a listening request. Reconsider streaming if long auditions show pressure on lower-memory devices.

Run the [repeatable test scenarios](../product/rediscovery.md#verification) for consent, invalid inputs, restarts, draft conflicts, unsupported formats and media failures. The source records and actual films travel with the private demonstration outside Git.
