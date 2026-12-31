# Default camera recording

An import uses a supported audio stream marked as default by the container. If several supported streams are marked as default, AAC breaks the tie. If there is no supported default, the existing AAC preference and first-supported fallback apply. The stream index selects both the decoded audio and its offset from the first video frame. The proxy and film take their audio from the resulting 48 kHz stereo WAV.

Reindexing keeps the stream already recorded in the catalog. Creating a project or choosing **Reimportar** applies the current selection. When the selected stream differs from the earlier AAC-first rule, the original hash stays the same and the new master, proxy and WAV have a different clip ID. This bypasses a cached alternate track from an interrupted import and preserves the artifacts and render identity of published edits.

The regression uses a generated MOV with a delayed 440 Hz default PCM track at 32 kHz and a secondary 990 Hz AAC track at 48 kHz. The earlier worker selected stream 2 and produced 990 Hz in the WAV, proxy and verified film. The fixed worker selects stream 1, records its 5,760-sample offset, and produces 440 Hz in all three outputs. The source hash and the old cached WAV stay intact. The selector tests also cover competing defaults, an unsupported APAC default and a video with no marked default. The export test uses FFmpeg on Linux and synthetic inputs.

An upgrade rehearsal reindexed and rendered a project created by the previous worker. The original publication kept its ID and checksum. Reimporting the same MOV produced a new verified 440 Hz film. The earlier 990 Hz film still played from history, and its checksum, proxy and WAV remained unchanged. The nine-file synthetic format lab also passed with the new track selection and all source hashes intact.

Run `pnpm exec vitest run tests/engines.test.ts tests/source.test.ts --maxWorkers=1`.
