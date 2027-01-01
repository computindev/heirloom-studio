# A moment from the microphone

H94 · JTBD-01, JTBD-03 · 1 January 2027

With a six-minute handheld recording of the sky, I heard birds, a few distant sounds and several loud microphone bumps. The only choice in the first local trial used the opening with a piano score, 14 seconds entirely without the microphone. This was a defensible default. It also hid the part of this recording that made it feel like a place.

## Acceptance contract before implementation

- For a long single video with a successful local listen and no detected speech, offer one alternative using only a continuous section of original sound. Keep arrival order first and the microphone closed there. The user explicitly chooses whether to listen. Do not start playback on opening a project.
- Exclude unknown, failed, simulated and incomplete analysis. Exclude any voice, text, laugh, reserved range or private interval in this recording. Keep the existing voice decision independent. Detection can miss speech. Say this before playback.
- Use only the existing local 100 ms measurements. Prefer a section with sustained audible sound, modest variation at its edges and no prominent level spike. Avoid the first and last second. Reject insufficient length, flat digital silence, isolated peaks and excessively loud samples. Deterministic at 30 fps. No further media analysis, additional provider, guessed source description or inferred subject.
- Audition exactly the proposed interval with the source snapshot. Keep continuous visual motion and all original sound through the three acts. Check the decoded output, timing and every join. Verify another choice still works, after a switch, cancellation or a changed selection. Preserve the old project and original.

