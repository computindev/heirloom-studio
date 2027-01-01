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

## Two archive prints on Bloodshot

H91 · REAL_MEDIA_VERIFIED · VISUALLY_INSPECTED · AUDIO_VERIFIED · Browser TV only · HUMAN_VALIDATION_PENDING

The owner selected **Conservar el silencio original** for two new, unrelated films. Both input containers have one video stream and no audio stream. Credits, timestamp caveats, rights, source bytes and film-specific receipts are in the offline *Películas sin sonido* study. The source copies passed their acquisition checks again after editing.

- [MF-0044.2, Farming; Dancing in Square](https://archive.org/details/mf0044.2crop10fpsa). Benjamin T. Gault, Chicago Academy of Sciences collections, CC0 1.0. The archive suggests 1925–27 with conflicting metadata. The 2020 container timestamp is from digitization. The place is uncertain. Download SHA-256 `6243154a7029e0521dee50bc4afaf7ddfbb7dc0714a65900993979ed5fcdd8c7`.
- [Giant trees of California](https://archive.org/details/csf_000010), Thomas A. Edison, Inc. (1912). San Francisco Public Library, F-Mis-1. California Audiovisual Preservation Project, Public Domain Mark 1.0. Access derivative SHA-256 `a569b4634131d3b6c0b3c3b97a9525c3b046fabccb10a5165fff09c010eb402c`.

| Bloodshot edition | Frames at 30 fps | Decoded samples per channel | SHA-256 prefix |
| --- | ---: | ---: | --- |
| Field and dance | 600 | 960,512 | `14fbe3cc11` |
| Same edit, now with a protected last shot | 600 | 960,512 | `14fbe3cc11` |
| Removed 79 frames from the middle | 521 | 834,560 | `1b0490cd45` |
| Paired TV response body | 521 | 834,560 | `1b0490cd45` |
| Shorter cut after choosing a narrower protection | 372 | 595,968 | `9c96aee253` |
| Final continuous passage | 310 | 496,640 | `fdf6f6ab33` |
| California opening | 420 | 672,768 | `d1d21bee37` |
| California, change only last shot | 420 | 672,768 | `b53829d48f` |

Every film decoded to zero on each channel at 48 kHz, including the padding. The AAC clock ended at exactly 1,600 samples per output frame. The 521-frame 1080p movie streamed in full to a paired 1920 × 1080 browser. The player was unmuted. It reported two dropped display frames during capture. The bytes matched the local MP4 and the link returned 404 after revocation. The 310-frame cut played unmuted outside Studio, offline, with zero reported drops. These are software-player checks. No physical TV, living-room speaker or audience trial is implied.

An independent import review caught a JPEG with an additional recording and a separate CAF file. The negative tests cover an appended MP4, native and XMP motion markers across a chunk boundary, a recorded sibling and the preserved prior edition. The guard runs before cache reuse. A suspected compound photo is refused even when its hidden video might be silent. Export a standalone still to choose the frame deliberately. This check covers known formats and markers. It cannot certify every proprietary camera bundle.

### Damaged AAC across decoder versions

For a 59-frame film, the track must cover 94,400 samples per channel before possible AAC padding. Replaced the middle AAC packet with 0xff. Ubuntu FFmpeg 6.1.1 ended decoding at 47,104 samples and returned status zero. Its report failed the sample check. FFmpeg 7.1.5 and 8.1.4 stopped with a media processing error. Neither path reaches publication. The first test only accepted a thrown error and failed in CI. Reproduced it on 6.1.1 locally and checked the specific failure outcomes on all three versions, retaining the second-channel, missing audio, extra audio and ordinary loudness cases.

```sh
pnpm exec vitest run tests/integration.test.ts --maxWorkers=1 -t 'archival silence checks'
```
