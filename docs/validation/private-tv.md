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
