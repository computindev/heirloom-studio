# Local recipes for a continuous recording

The 20-second archival dance film has one source recording. At 30 fps, its three acts cover source frames [0, 200), [200, 400) and [400, 600). Reversing the acts used to open on the last third of the dance. Rotating them placed the beginning at the end.

We checked the saved project manifest and the same edit passed as a pending draft. Both produced just the original sequence. The rendered editing room offered no alternate-order button and displayed “No hay otro orden que mantenga la grabación continua.”

For albums with fewer than three available sources, the local recipes move complete passages from the current edit. Adjacent ranges in the same video stay together across act boundaries and changes to the microphone, score or recording level. A protected selection travels with its passage and retains its picture overlay and mix. Disjoint excerpts and repeated photographic holds can still change places. An explicit sound change can keep the same picture order.

Run these checks from the project root.

```sh
pnpm exec vitest run tests/unit.test.ts -t 'short-album recipes|protected selection moves|recipes can reorder|continuous archival recording' --maxWorkers=1
```
