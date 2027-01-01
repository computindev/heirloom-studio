# Local captions for an approved film

In the Studio preview, open **Subtítulos locales** on the current verified export. A compact recovery offers an empty track. When Studio already shows eligible film captions, the owner can explicitly copy those lines into a draft. Mark the start and end during playback or enter frame numbers at 30 fps. Add a line, review its wording and timing, then save. A review can be previewed, revised or cancelled. Draft previews are labeled and downloads carry a separate `.local.borrador` filename. Unsaved text stays in tab memory. Studio warns before navigating away from corrections, and a failed refresh preserves both the editor and its current line. A generation conflict lets the owner download the reviewed draft or explicitly discard it to open the latest saved version. Each saved line can be edited or removed. Removing the whole track requires confirmation.

If copied lines are too long or overlap, Studio opens the first line that needs attention. Each correction can be applied while other lines still need work. Review validates the whole track before saving.

The editor accepts up to 512 ordered, nonoverlapping lines. Each line has 1–300 characters of single-line plain text. Its end frame is exclusive. Adjacent lines may share a boundary. English, Spanish and unidentified language are supported. Studio’s native text track, dialogue search, navigation and separate SRT/WebVTT downloads use the selected source. Local downloads include `.local` in their filename. To move these captions, download a sidecar and keep it beside the MP4. A recovered project receives its own identity and starts without an owner track.

## Owner-side read API

`readOwnerCaptionTrack` in `src/server/owner-captions.ts` accepts an exact publication identity and returns a promise.

```ts
const state = await readOwnerCaptionTrack({ projectId, revision, artifactId, sha256 });
if (state.track) {
  const vtt = captionFile(state.track.cues, "vtt");
  const language = state.track.language; // "en", "es", or absent
}
```

The result is `{generation, track}`. A valid retained edition with no track returns `track: null`. A missing edition, incompatible receipt or changed movie fails the read. The getter fingerprints the selected movie, checks its retained publication and reads an exact-key row from the local jobs database. In the comparison history, the owner can explicitly open the selected older export’s saved local track for playback and sidecar downloads. The server checks the exact project, revision, artifact ID and final digest on that read. Editing requires the current completed export. Reading this API grants no playback access.

Both Studio server functions check the loopback request and return private, uncached responses. Saving compares the reviewed generation in a SQLite transaction. Deletion clears the text and advances the generation. The row follows project deletion through a foreign key. Ordinary project saves update the parent row in place. The portable project format, project catalog and MP4 contain no new caption data.

## Verification

The first storage acceptance run failed because the independent caption API was missing. The focused unit cases now exercise exact identity, concurrent saves, deletion and stale retries, ordinary worker updates, project deletion, edited film bytes, invalid receipts, cue limits and frame boundaries.

The browser acceptance creates a synthetic film, adds synthetic source transcript data, exports a compact copy and recovers it through Studio. It authors a sound caption at the player, reloads, corrects the text and timing, checks both downloads and enables the native text track. It compares the MP4 digest and project record before and after, verifies the compact catalog’s empty transcripts, and checks a second portable export. A separate film exercises explicit copying, a hidden out-of-cut line, cancelling, keyboard activation, source and language changes, and a deletion rejected after another tab saves. The draft-protection test interrupts a read, declines navigation and rescues both corrections after a concurrent save. The history test selects two retained revisions with identical MP4 bytes and verifies that each exposes only its own local track. Browser coverage includes a 360-pixel-wide Chromium viewport.

Type checking, all 39 focused unit tests and all seven browser tests passed on Linux. Run the storage and existing caption regressions from the repository root.

```sh
pnpm install --offline --frozen-lockfile
pnpm typecheck
pnpm exec vitest run tests/owner-captions.test.ts tests/captions.test.ts tests/jobs.test.ts tests/versions.test.ts --maxWorkers=1
```

For the isolated Chromium check, select local Chromium using `PLAYWRIGHT_CHROME_PATH` if needed. The temporary config uses Studio port 4282 and the two supervised TV port settings use 4283 and 4284.

```sh
export HS_TEST_ENV="$(pnpm exec tsx -e 'import {fixture} from "./tests/fixtures"; console.log(JSON.stringify(fixture()))')"
sed 's/3157/4282/g' playwright.config.ts > .owner-acceptance.config.ts
BLOODSHOT_ENABLED=false WHISPER_PATH=/dev/null WHISPER_MODEL=/dev/null MEDIA_CONCURRENCY=1 \
  STUDIO_TEST_TV_OWNER_PORT=4283 STUDIO_TEST_TV_PORT=4284 \
  pnpm exec playwright test --config=.owner-acceptance.config.ts tests/owner-captions.spec.ts tests/captions.spec.ts --workers=1
rm .owner-acceptance.config.ts
```
