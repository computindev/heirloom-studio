# Private metadata in paired-TV playback

On a Studio host, the first movie request for a local grant verifies the pinned file and inspects its container, streams and chapters. A tagged original-quality film gets a separate viewing copy with the approved picture and sound. The grant keeps its original approval digest, selected subtitles, expiry and resume position. For a light grant, Studio verifies the digest of the smaller rendition. HEAD and byte ranges use the same viewing file as playback. The server checks permission again after preparation.

The receiving household serves the files in its verified offline package. The sender prepares its film with the same tag-removing remux. The receiving computer can restart and play with both media tools offline.

## Reproduce

```sh
pnpm exec vitest run tests/tv.test.ts tests/tv-copy.test.ts tests/tv-caption-grant.test.ts
pnpm exec playwright test --config tests/tv.config.ts tv.spec.ts -g 'approve once|an opt-in light'
pnpm exec playwright test --config tests/tv.config.ts tv-household.spec.ts
```

The synthetic tests check that a paired guest can play a historical cut while its private comment and audio handler are absent from the delivered file. A suffix request must return the last 32 bytes of that same file. The tests also cover light copies from tagged inputs, original and light grants after a service restart, and permission expiring while a range is being prepared.

## Licensed chapter trial

A Linux loopback trial used an 11-second Studio cut of _Bird in Lamar Valley_ by ערן, trimmed to portrait video with its source audio. The trial issued a local grant, saved frame 76 as its resume position, then restarted the permission store before the first playback request. [Source](https://commons.wikimedia.org/wiki/File:LamarValley3-10Am140626.webm) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

| Check                                      | Result                                                                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Concurrent HEAD, full GET and suffix GET   | 200, 200 and 206. The content length and last 256 bytes matched the full response.                                              |
| Viewing MP4                                | 330 frames, one H.264 video stream and one AAC audio stream. The container and stream tags passed the viewing rules.            |
| Picture and sound                          | Separate SHA-256 checks of the encoded video and audio packets matched the approved film.                                       |
| Grant after playback                       | The viewing file had a different SHA-256. The recorded approval digest, original file bytes and resume frame 76 were preserved. |
| Private grant file modified after playback | The next HEAD returned 404, even after the first viewing copy was cached.                                                       |

## Back on a slow television connection

H139 · Chromium receiver simulation · 2 January 2027

GitHub's first run on main after PR 106 failed to focus **Ver juntos** after rewinding to zero. The original browser contract could pass on the next run. A TV can report a four-second start before any metadata arrives. Press Left and then Back immediately. Its requested time is now zero even though no frame has loaded.

On a new paired receiver, start a film and return at four seconds. On both later starts, hold the whole MP4 response. Check that the clock is four seconds and the player still has no metadata. Press Back alone first. Focus should return to **Continuar**. Start again, press Left then Back. Focus should return to **Ver juntos**. Do not wait for a session refresh to correct the choice.

```sh
pnpm exec playwright test --config tests/tv.config.ts tv.spec.ts --workers=1 --repeat-each=2 -g 'Back focuses|a deliberate rewind|retry a failed final checkpoint|retry a stalled seek'
```

The held response failed at the second Back in fb0f20d. In 5ef04f1 the requested start is tracked only while that player awaits metadata. An explicit change before Back is a new checkpoint. The normal path still ignores unready media, failed starts and loaded films that have lost their source. Replaying just a marked answer keeps the feature film's own place. Physical remote validation remains open.

The four focused scenarios passed twice each in local Chromium with FFmpeg 6.1, including a delayed server write and a stalled seek while paused.
