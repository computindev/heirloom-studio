# Hearing a reply behind the wind

The first automatic edit kept a 2.43 s fragment of a much longer conversation. It dropped a question, the laugh, another person asking it again and the lead-in to the reply. A second recording picked up people talking in the snow. Its first analysis had found no speech. Both are US National Park Service B-roll from Yellowstone. The people, dates and relationships in the two shots are independent.

## Repeat the listening trial

1. Use the 230-asset collection with 200 distinct photos and 30 different videos. Select local listening, English, three minutes, Ternura and Bloodshot. Install local Whisper with token confidence output for the text test. Use the same ordered album and music for both runs.
2. In **Una voz para empezar**, choose **Ir a la voz**. Listen through the second shot. Compare the exported film offline against the source, then repeat the request to make the edit more intimate, add photos and preserve the second scene's original voice. Check the same source time and verify both sides before approving.
3. Compare voice windows and captions in Clips. For a voice without words, choose **Por escuchar**. Compare the detected audio with the original. Transcription is optional. An empty transcript leaves the voice available for private review.
4. Run `pnpm test`, `pnpm test:integration` and `pnpm exec playwright test tests/captions.spec.ts tests/finder.spec.ts --workers=1`. Exercise agent proposals, reserved audio, search, captions and local playback. Review explicit privacy flags in other languages too.

## Recorded evidence · 1 January 2027

The comparison uses 30 fps project frames with an exclusive end. The second import reused 1,410 hash-checked media preparation files and recomputed detection, recognition, the three story choices and exports. The first trial included a real interruption. These timings cannot be compared as cold starts.

| Recording | First analysis | After a second listen |
| --- | --- | --- |
| 078, summer crowd | Two short detections. Second shot [516, 589) | First detection [27, 51) and a longer exchange [278, 722). Second shot [266, 722) starts at film frame 120 with the original mic and no music. |
| 087, snow | No detection | Two exchanges [26, 177), [361, 435). The film plays the first and the browser can find the second. No reliable text. |
| 104, eruption | Crowd under a loud roar | Same two short detections. Voices are audible. Words remain difficult to distinguish. |
| 095, wind | A faint interjection in the listening pass | Still missed. Check the recording if the distinction matters. |
| 121, birds | No conversation | A short sound on the filtered pass did not qualify. |

In the full three-minute first and revised exports of this replay, the second shot occupies 15.20 seconds. Both files show and play the exchange, including a cough near the end. The opening recording has zero measured offset in the two mixes. Each of the other clearly audible recordings matched its source at zero lag as well. Very low noise and digital silence cannot establish sync. Both files decoded to 5,400 frames. They played through in a separate browser with the network disabled and unmuted audio. The player reported 134 and 118 display drops respectively out of 5,396 reported frames. The app's proxy preview is an audition. Listen to the final file to assess the actual mix.

| MP4 | SHA-256 | Integrated loudness | True peak |
| --- | --- | ---: | ---: |
| G · new voice-led edit | `a985a8a22ae500056ce455c399ba9e5cf55366de3bacee3d2b74783867f56df4` | −14.24 LUFS | −1.89 dBTP |
| H · revised, with three photos | `e6b4927ff4d9c876496b21efeb6075ff328f1cf704ddf5213a559d57ed9b9d7d` | −14.27 LUFS | −1.21 dBTP |

The exported replay combined the detection work with the Director's new photo selection. Rerunning the 30 recordings plus eight earlier clips, three original Walzer pieces, a quiet garden, a twenty-minute hidden-voice control and three Spanish readings preserved the chosen shot. No music control was selected as speech. The long control kept [31888, 31997). The later privacy changes preserved the three accepted outdoor lines and marked an earlier omission. They changed the review metadata. They did not produce a new picture edit.

## Why the extra pass is bounded

An unfiltered Silero scan runs first. For sources up to 90 s, with under 20% detected speech and no single detection of two seconds, try the same detector on 180–3800 Hz audio raised by 18 dB. Filtered input uses start/release thresholds 0.50/0.25 and four confident windows. The first pass uses 0.68/0.38 and five. Require at least 36 additional frames in one exchange after subtracting overlaps and excluding pauses. Only the detector uses filtered audio. Transcription and the final mix use the original recording. A new cache suffix distinguishes fresh measurements. Existing approved movies remain unchanged.

A window is evidence that something sounds like speech. Whisper's full JSON must also support the text before new words reach the index. Ignore special tokens, require a minimum word-piece probability of 0.30, a mean of 0.65 and acoustic support of at least six frames, one fifth of the proposed line and three frames per word. These are local heuristics. A spoken question in 078 is real, but its approximate recognition interval starts several seconds early. Full-length outdoor dialogue is still a listening task. These examples cannot establish recall or word accuracy for a family.

## A privacy request can fall in the gap

Independent Spanish fixtures exposed a failure in a proposed guard. Silero marked [15, 45) and [110, 140). Whisper placed a request for privacy inside the undetected middle. After withholding the text it was still possible to turn on [51, 109) with **Toma 1 con audio**. The corrected guard includes the contributing recognition interval and its associated detector exchanges. It carries only times and a boundary flag. A normal agent proposal and a direct draft now both reject that edit. Manual listening remains available.

A second fixture used a 51-frame hesitation within one continuous detection. The request still applies. A separate reply beyond that exchange can remain searchable and scored. Removing uncertain words does not create an exact quote or a new interpretation across the missing phrase. Clips, dialogue and captions mark the omission. An eleven-word line backed by 13 frames stays out of the index. A trusted sensitive flag still applies independently of the local language rules.

A separate check exported and verified a small synthetic project with and without transcript opt-in. A fresh process opened each restored library, duplicated the project and captured another revision. The reserved interval survived all three steps. The uncertain words stayed out of both project files, and the independent accepted line traveled only with opt-in. These checks limit automatic use. They do not guarantee detection of every private utterance or redact speech from a family-approved recording.

### When the ending is unclear

The first review caught a missing final qualification. Keeping “Lo logramos” while dropping a doubtful “era broma” suggested a celebration. Two regressions failed on that edit. The catalog now retains a trailing omission on the last supported line of that exchange, even when a later exchange follows. The visible caption is “Lo logramos …”. No celebration score is selected. A separate memory retains its own interpretation. Captions, spoken phrase matching, the agent catalog and authorized search carry the boundary.

A final replay of the same 46 inputs changed only the trailing marker after “Really?” in 078. The other words, voice windows and all three proposed shot sequences stayed the same. This check compared decisions. The two MP4s above were exported before the last transcript correction. Their saved caption choices do not update retroactively.

## Browser observations

One protected preview produced several playback events after a single click. A trace showed two extra seeks to the same start time. The player now uses the cued position when it is already correct. The protection checks passed three repetitions, including a separate delayed mobile load with early confirmation, scrubbing and replay.

One concurrent browser run also timed out waiting for a subtitle download without a language tag. Twelve repeat cases downloaded both formats, and the combined finder and caption run passed all twelve scenarios. No trace identified a cause for the first timeout. Keep tracing enabled on recurrence.

The creative judgment here belongs to agents. The longer exchange gives the question time to land. A real family might prefer the shorter ending or a different scene.
