# Family voice note film

The owner reviews one short recording and a small sequence of photographs, identifies the storyteller, confirms permission, and creates an editable project on this device. The complete recording plays once in order. Creating the film does not transcribe, clone, score, or send the voice to a provider.

The project records which assets are originals and which are generated for editing. Validation uses generated local tones and distinct stills, checks decoded audio across every cut, and exercises export and independent archive restore. Owner review of real voices and images is separate.

## Owner workflow

Open **Nuevo proyecto → Crear con una nota de voz y fotos**. Supply a title, a speaker credit, one WAV, MP3 or M4A, and three to five distinct JPEG, PNG or WebP photographs. Each file is limited to 32 MiB. The recording can run for up to one minute and needs two seconds per photo. Review the soundtrack and the synchronized picture sequence. Keep the even division or [mark when each photo changes](voice-timing.md), then confirm local family use. Changing the selection requires another confirmation.

The route accepts selected files on the loopback origin. It fixes demuxers, caps file sizes and decode time, stages generated filenames and publishes a verified family batch. The ordinary import path remains available. The manual project inherits the family provider restrictions. Its first assembly uses open microphones, muted music and a private digital-silence bed. It performs no transcription or voice synthesis.

## Originals and edits

The selected recording stays intact on the owner's device. Studio saves a digest-addressed copy under the private imports directory `.voice-originals`. Three to five unmodified photographs accompany a generated 1080p, 30 fps camera MOV in the verified family batch. The MOV fits the complete photographs inside the frame and pairs their owner-selected sequence with one 48 kHz stereo PCM track. AAC in an M4A follows the declared playback endpoint. The last picture rounds up to the next video frame. The normalized recording can therefore have less than one frame of end padding.

The first edit cuts that single prepared source exactly at the photograph boundaries. This preserves the standard mixer's continuous-recording behavior across edits. Trimming or moving a cut moves its matching section of the narration. The separate original photographs are available in Clips for illustrating further edits. Changing the initial photo order independently of the speech is possible in the pre-creation review. The ordinary movie mix applies its normal short fades at the two outside edges.

An editable portable backup always contains the prepared editing media, the approved movie and its timeline. Choosing to include originals adds the exact uploaded audio, photographs and prepared MOV. The manifest names the raw audio under `voiceNote.original`; its filename carries its SHA-256 digest. Restoring this audio keeps it private to the restored project. A compact backup omits the standalone audio file. Including family contributions also takes the speaker credit and reviewed context along.

## Reproduce the media checks

From this worktree, with its installed Node dependencies, FFmpeg and ffprobe on PATH:

```sh
pnpm exec vitest run tests/voice-note.test.ts --maxWorkers=1
pnpm exec tsc --noEmit
```

The test creates private temporary libraries and direct in-process requests. It needs no running Studio, credentials, network endpoint or uploaded family material. On Linux, prefix either command with `taskset -c N` to bind it and its children to an available core.

The test uses three colored photos, a 6.041-second codec fixture and a 9.041-second PCM frequency sweep. It checks rejected origin and missing permission, idempotent submission, the selected raw file by digest, and sample-for-sample identity between the recording and the prepared MOV. In the exported movie it checks all 272 decoded frames with changes at frames 70 and 201, the three nonoverlapping microphone-open cuts, and correlation above 0.97 for 20 ms interior blocks aligned to the input, including both picture changes. Static imagery and the outside fades are intentional. A separate process restores the project after the original inputs are disconnected. With the first workspace also disconnected, another process trims and exports a second revision. The test checks the optional speaker credit, standalone original and compact-copy omissions. Human listening quality, real family consent, and physical TV playback require separate owner review.

## Recording fidelity at intake

Creation checks decoder errors and compares the decoded sample count with the recording's declared duration. For M4A it also checks the container playback duration. MP3 permits a small sample-rate-dependent allowance for encoder priming and final-packet padding. Damaged streams, unsupported gaps that would shorten playback, completely digital-silent recordings and ambiguous multiple audio tracks are rejected before publication. The minimum duration uses decoded samples before rounding to video frames.

The regression set includes corrupted AAC packets in a fast-start M4A, a timestamp gap, digital silence, multiple tracks and intact AAC, ALAC, MP3 and PCM examples. It also reuses a folder whose prior speaker credit was corrected and verifies that a newly reviewed voice project keeps its explicitly submitted credit. Use an archive tool from this feature revision or later to include the standalone recording when exporting. Earlier binaries predate the voice-original field.
