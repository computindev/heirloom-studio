# Choosing 1,000 photographs and 150 videos

## Owner contract

A local folder can hold up to 1,150 supported media items when it includes photos. For video alone the cap is 150. A browser upload can add one WAV or MP3 track. Each file must contain data and be under 8 GiB. The browser's selection order is preserved even when filenames or bytes repeat. Existing folders use filename order. For a four-digit sequence, use names like `0001.jpg` and `1000.jpg`. The local agent accepts the same folder ID and `photos: true`.

**Nuevo proyecto** accepts a drop, a file selection or an existing local folder. **Cancelar copia** interrupts the transfer. Publication of a complete folder can win a race with cancellation. Show that folder when the server reports success, and reconcile against the library after an interrupted response.

Local preparation keeps the first valid representative of identical media. It fingerprints each path and prepares a separate, verified temporary snapshot for the decoder. A changed path can fail independently. An incorrect image suffix can fail while a valid copy still opens. Allow space for every uploaded file, temporary originals for concurrent decoders, unique proxies, audio and exports. Distinct bytes can still be visually similar.

The requested film length stays between 1.5 and 600 seconds. Studio and agents report available duration if duplication leaves too little footage. Confirm the shorter choice before proceeding. The local duration check precedes paid analysis of the selection. Manual mode runs locally. Automatic analysis and direction may incur charges and still require project consent and explicit agent authorization for external operations. Google Photos keeps its own 230 mixed or 30 video limit. Family contributions retain the eight-item cap.

## Two separate trials on Linux

The test browser used local requests only. Each trial compared all 1,150 ordered uploaded files against prior SHA-256 digests, including the final video. Storage, CPU, short fixture length and a virtual display make the timings specific to this machine.

| Evidence | Licensed album with repeated sources | Unique calibration items |
| --- | ---: | ---: |
| Selection | 1,000 photos + 150 videos | 1,000 photos + 150 videos |
| Uploaded bytes | 987,014,820 | 4,183,182 |
| Distinct sources in Studio and in the agent | 230 | 1,150 |
| Repeated items | 920 | 0 |
| Thumbnails loaded at first view, 390 px | 18 | 19 |
| Thumbnails after visiting the end | 46 | 46 |
| First view / end of catalog, ms | 2,067 / 2,290 | 2,805 / 3,471 |

1. Start with the [230-source film album](distinct-album.md). Use every original once, then four rounds of smaller exact copies of the same media types. The browser preserved the order and took 13.765 s through the first copy. For the indexing trial, prefill 1,410 verified cache entries. Stop the worker after 53 of 1,150 items. Reclaim the same job under a new attempt after lease expiry. The browser offered three stories of 5,400 frames, with 60, 36 and 55 shots. A separate warm reindex took 37.715 s and returned the same stories. Check the count of copies and locate the 230th unique source.
2. Generate 1,000 numbered stills and 150 distinct two-second H.264 files with FFmpeg. Select one extra file and observe rejection before upload. Start a large licensed transfer, cancel with two files staged and verify an empty staging area. Retry in the same browser with the calibration set. Its small inputs took 551 ms to upload. A cold worker took 174.93 s through indexing and two story suggestions. Verify the final source and check for horizontal overflow.

The first trial measures large input bytes with repeated content and a warm media cache. The second measures a high unique count with small files. Large, distinct phone originals on a low-space computer still require a separate trial. Neither timing predicts final render speed.

## Regression checks

```sh
(ulimit -n 128 && pnpm exec vitest run tests/album-import.test.ts --maxWorkers=1)
pnpm exec playwright test tests/first-film.spec.ts tests/local.spec.ts --workers=1
```

The multipart tests check positions and bytes, duplicate names, earlier three-digit folders, both local maxima with a track, overflows, cancellation, CLI access and automatic permissions. Simulated decoders and providers verify that failed owners of a shared decode cannot poison good copies and a retry after an explicit refresh uses the current folder.

## Failure trials before integration

A separate review proposed three counterexamples. Each failed in the lab before the correction.

- Inject a full disk while copying the second of two valid stills. The first alone would have covered the film. Preparation previously reached analysis. It now reports a storage problem, makes zero analysis attempts and preserves both originals. A real device whose entire filesystem is full may also be unable to save the error. Free space before retrying.
- Replace both original files of a saved edit with three copies of a new file. The failed refresh formerly changed the beat identity and reported two duplicates against the old catalog. It also requested analysis before discovering the missing sources. Source and protection checks now precede the first request. The previous cut, catalog and counts stay together on failure.
- Use a two-track MOV. A new import chooses 440 Hz. A refresh of an older unfinished project retains its 990 Hz stream. The provider test indexes two streams of the same source and repeats both calls. It should receive the right words per stream and make no repeat requests. Old transcription caches that cannot identify the track are skipped. The next authorized automatic reanalysis may incur a charge.

```sh
pnpm exec vitest run tests/source.test.ts tests/ai-signals.test.ts tests/album-import.test.ts --maxWorkers=1
pnpm exec vitest run tests/index-retry.test.ts tests/automatic.test.ts tests/story.test.ts tests/archive.test.ts --maxWorkers=1
```

The two commands passed 22 and 17 checks on Linux. A Chromium run also passed initial story selection, a lost import response, a stills-only export and recovery of a failed first direction without resending the catalog. API traffic used test doubles.
