# Local recipes for a continuous recording

The 20-second archival dance film has one source recording. At 30 fps, its three acts cover source frames [0, 200), [200, 400) and [400, 600). Reversing the acts used to open on the last third of the dance. Rotating them placed the beginning at the end.

We checked the saved project manifest and the same edit passed as a pending draft. Both produced just the original sequence. The rendered editing room offered no alternate-order button and displayed “No hay otro orden que mantenga la grabación continua.”

For albums with fewer than three available sources, the local recipes move complete passages from the current edit. Adjacent ranges in the same video stay together across act boundaries and changes to the microphone, score or recording level. A protected selection travels with its passage and retains its picture overlay and mix. Disjoint excerpts and repeated photographic holds can still change places. An explicit sound change can keep the same picture order.

Run these checks from the project root.

```sh
pnpm exec vitest run tests/unit.test.ts -t 'short-album recipes|protected selection moves|recipes can reorder|continuous archival recording' --maxWorkers=1
```

## A shorter ending without a displaced beginning

H93 · The [two silent films](archival-silence.md) were checked in the browser and against all decoded frames. Asking for another montage from the recording explained the constraint, retained the available movie and showed no retry error. The saved and pending orders both remained chronological. The owner could still move an individual boundary.

For Gault's footage the owner first protected frames 400–599. A change to the middle still preserved all 200. An attempt to replace the protected ending failed with `kept_moment` and left the revision and MP4 untouched. For this experiment the owner then deliberately selected a shorter protected ending, frames 455–569 inclusive. The 372-frame edit had a visible jump between the two field views at 4.9 s. The 310-frame interpretation instead ran continuously from frame 260 through 569, with the same final 115 frames protected. This leaves the few seconds of movement and the short dance together while dropping the damaged tail.

Compared frame by frame with the corresponding region of the 600-frame film, the maximum mean absolute luma difference per frame at 96 × 54 was 0.230 on a scale of 255. Compared with the previous edit it was below 0.200 for the protected 115 frames. This tolerates recompression. It is independent of the exact in/out checks. The image still carries grain and film damage. The original timing gives very little time for the dance. No interpolation or invented frames were used.

```sh
pnpm exec playwright test tests/other-cut.spec.ts -g 'continuous recording' --workers=1
```

Integration found an older expectation that a disconnected automatic project would shuffle three adjacent ranges around an illustrated, protected recording. That would send the beginning to the end solely because the microphone changed. The integration case now checks both outcomes on the same offline project. A single take remains intact with the continuity notice. Giving the film a separate final photograph makes another order valid. The new proposal leads with the photograph, retains the adjoining ranges and protection together, and leaves the original export and provider usage unchanged.

The owner recovery browser check also used two adjacent ranges from one recording and a protected shot from a second one. The old assertion waited for a third recipe with a duplicate order. It now checks both distinct arrangements, listens to the protection in each, publishes the second order and compares the clip IDs and every in and out frame of the run. The previous version remains playable. A later proposal must retain the protected microphone and its music choice.
