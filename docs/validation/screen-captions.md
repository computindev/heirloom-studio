# Keep subtitles on during a shared screening

On a paired TV, press ↑ during playback to turn subtitles on. The setting follows the viewer to the next film with an approved track. Each film uses the words and language its owner shared. Press ↑ again during normal playback to turn subtitles off for this screen.

A regular TV saves one random grant ID in `heirloom.tv.captions`. When another film has a decoded picture and its approved track has loaded, its ID replaces the earlier ID. Withdrawing the earlier film then leaves the new film playing with captions. Browsing a cover or encountering a subtitle error leaves the marker on the earlier film. If that grant disappears first, the next session check clears the setting.

Reload and reconnect restore the marker after the receiver confirms its grant still exists. Unlinking clears it. Guest screens and browsers with storage disabled keep the setting in memory during the visit. The storage format is the same as in earlier receivers. The owner still controls which film and track each screen can fetch.

## Linux Chromium rehearsal

The original receiver showed an English cue on a second film after a viewer enabled Spanish captions on the first. When the owner withdrew the first film, the next session response still included the second film and its approved captions. The receiver cleared its only marker and dropped the English track.

The regression test plays two generated 15-second films. It observes zero WebVTT requests before the viewer enables captions and sees only the Spanish track while browsing the second cover. The first English track request fails deliberately. The Spanish marker survives, and ↑ retries the English track. While the English cue is visible, the owner withdraws the Spanish film. The test waits for the TV to observe the smaller library, checks the visible cue and the playing state, and confirms that the withdrawn track returns HTTP 404. It checks the English track again after reconnect and reload.

A second case restores an older single-ID marker, then withdraws its film while the viewer is on the next cover. The new film plays with zero subtitle requests. Separate cases exercise guest exit and a browser that throws a storage access error.

All 18 Chromium scenarios passed in 2.8 minutes. All seven focused grant and viewing-copy tests passed, along with type checking and formatting. The rehearsal used Linux Chromium on loopback with generated pictures and tones. Physical TV hardware was outside this trial.

Run from the project root with Node 24, FFmpeg, FFprobe and Chromium installed.

```sh
TV_TEST_OWNER_PORT=43781 TV_TEST_PORT=43782 nice -n 10 pnpm exec playwright test --config tests/tv.config.ts tests/tv.spec.ts --workers=1
TV_TEST_OWNER_PORT=43781 TV_TEST_PORT=43782 nice -n 10 pnpm exec vitest run tests/tv-caption-grant.test.ts tests/tv-copy.test.ts --maxWorkers=1
pnpm typecheck
pnpm exec prettier --check src/tv/player.tsx src/tv/receiver.tsx tests/tv.spec.ts docs/validation/screen-captions.md
```
