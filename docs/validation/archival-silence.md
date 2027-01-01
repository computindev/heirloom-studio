# Archival silence

The owner can choose **Conservar el silencio original** when starting a manual local project. It accepts photographs and moving images that were recorded without an audio track. Studio prepares and renders it locally. The owner explicitly chooses silence for each new project.

## Acceptance contract

- The choice applies to the whole selected set and to later revisions of this project. An original containing any audio stream, including an unsupported or digitally silent one, stops the operation and identifies the selection problem. An unreadable selected file also stops the operation. The owner can choose other originals or start a scored project. A failed refresh preserves the previous approved film.
- Locally prepared pictures follow the existing edit, finish and frame checks. The soundtrack selector, music presets, auditions, voice analysis and remote direction cannot introduce a score or replace the owner's choice. The private, digest-pinned, stereo zero PCM bed has an empty beat grid. It stays separate from the voice-note project type, which still requires audible narration.
- FFmpeg and Bloodshot produce an H.264 MP4 with one stereo 48 kHz AAC stream for ordinary players and TV. Final approval requires complete decoding of the expected picture frames and both audio channels. Every decoded sample must equal digital zero, including AAC padding. Missing audio, a second audio stream, corruption, a shortened stream or any nonzero sample fails. A silence receipt records the measurement without inventing a loudness or true peak.
- The render plan, mix identity, verified output, edit history, TV selection, and compact and full editable backups keep the same delivery intent. Opening a prior scored, voice-note or imported-soundtrack project continues to require the standard audible mix. Replaying and re-exporting a restored silent project works offline.

## Verification

In **Nuevo proyecto**, keep **Manual · sin conexión** and select **Conservar el silencio original** under **Pista musical**. Import or choose a local folder, include any photographs you want, and create the film. Style choices control the pictures and transitions. A successful film shows **Silencio original verificado · AAC estéreo a 48 kHz** in the preview. The delivery receipt stores the decoded sample count per channel. Integrated loudness and true peak are empty for this delivery.

Run the focused checks from the repository root with the project’s Node and FFmpeg toolchains.

```sh
pnpm exec vitest run tests/integration.test.ts tests/source.test.ts -t 'archival silence' --maxWorkers=1
pnpm exec vitest run tests/engines.test.ts tests/unit.test.ts -t 'archival audio policy|continuous archival recording' --maxWorkers=1
pnpm exec playwright test tests/duration.spec.ts -g 'conservar el silencio original' --workers=1
```

The media fixture combines a trackless test pattern and a photograph. Its 59-frame first cut ends at sample 94,400 on each channel. The strict decoder checks both channels and all returned AAC padding. It detects a quiet signal isolated to the second channel, a damaged packet, missing or extra streams, and incomplete playback. An uploaded copy of the private WAV exercises the ordinary audible-mix rejection. Intake tests keep the previous edition when an original is unreadable or contains recorded sound, a digital-zero audio track or an unsupported audio track.

The same fixture covers a longer edited version, a cache hit, original and lightweight TV viewing copies, and rebuilding the picture and audio after removing each restored playback file. Full and compact project copies retain the verified film, private WAV and editing media. The full copy also retains the selected originals. Restoring into a fresh library keeps the private WAV out of the soundtrack picker.

An editing-room check follows a single 600-frame recording across its three consecutive acts. The project retains the original order and the protected-shot controls describe its frames. Repeated photographs and disjoint excerpts keep their existing guidance.

The browser check creates a local film from a photograph and checks the owner’s choices, editing controls and receipt. Its temporary library and the media tests use synthetic inputs. Independent viewing can use public-domain trackless footage. Physical television playback requires a separate viewing.
