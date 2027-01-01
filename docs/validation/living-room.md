# A second screen for La espera

31 December 2026 · JTBD 06, 07 · STORY-005 and STORY-009 · Canonical journey steps 19–22

**Question.** Can someone watch a chosen version with a remote alone, including after a connection break, while the owner can still control what reaches each TV?

**Decision.** Use a browser receiver with its own grant. Mirroring still works when a television lacks a usable browser. The owner can choose an exact copy or a smaller one with identical audio. Pairing by itself confers no film access. Each receiver needs independent permission. Revisit streaming formats when a household network or actual device demonstrates a codec or throughput problem. A physical family pilot remains a separate milestone.

## Reproduce

Follow [the manager guide](../architecture/television.md). Run `pnpm test:tv` for the disposable synthetic host with controlled revocation, range interruption, lost acknowledgement, caption failure, guest exit and keyboard examples. For a manual trial, use the verified [five-cut project](listening-room.md) in a fresh library and four isolated browser contexts. Never publish a live QR code, challenge, cookie, manager link, local address or private footage in an evidence bundle.

1. From the fifth export open **Ver en TV** and activate the household service. Check all five revisions in the manager. Leave the manager on this computer. Open a separate receiver and scan its QR with a second client. This trial decoded actual QR pixels with a software reader and used a 390 × 844 phone viewport. Confirm the matching numeric code. Check the empty screen before granting a film.
2. Give the first screen the three-minute fifth film for 24 hours. Choose a title, a cover, three named moments and the saved captions. Close the requesting client and the Studio tab. Leave the local process running. After pairing, the receiver uses only its own session. Inspect the allowed film and caption file and try the same URL from an unpaired client.
3. Use OK, ↑, Back and directional keys. Pause the interview, reload, resume and jump to the second chapter. Interrupt the network. Verify that pictures disappear while disconnected. Restore it and resume. Add the fourth film without captions. Confirm the unfinished film stays selected and the older film has no caption access. Withdraw the playing older film.
4. Pair a second screen by six digits. Give it the fifth cut in **Copia ligera** with no captions or chapters. Change screens in the manager during preparation. Verify progress names the destination, only the owner sees it, the second screen remains empty and revocation is still available. Each screen must reject the other screen's media. Revoke the first screen while it plays.
5. Close the manager and watch through the end at normal speed. Start again, leave and revoke the second screen. Both former film URLs must now fail. For a device trial repeat from a seat three metres away with the actual remote and speakers. Include power cycling and a real router interruption.

## Machine results

Chrome on Linux, software playback with four shared CPU cores. Browser contexts used loopback. No request left the host. Two complete second-screen trials ended without JavaScript errors or an outstanding grant. These are two observations, not a latency guarantee.

| Check | Earlier run | Progress and caption revision |
| --- | --- | --- |
| Open the preview through manager availability | 4.94 s | 22.25 s |
| Share original through first playable selection | 2.61 s | 5.13 s |
| First decoded frame after OK | 110 ms | 280 ms |
| Error after pausing and reloading | 12 ms | 20 ms |
| Error after losing the connection at one minute | 2.5 ms | 4.8 ms |
| Withdraw the historical cut | 1.01 s | 1.46 s |
| Prepare and retrieve the smaller cut | 102.47 s | 68.40 s |
| Remove the first screen during playback | 1.49 s | 2.55 s |
| Second receiver, time to first frame | 129 ms | 89 ms |
| Playback elapsed for 180 s, including polling | 194.97 s | 184.58 s |
| Browser display drops out of 5,400 | 559 | 457 |

The first receiver's MP4 and WebVTT matched the approved hashes. No project ID or editing credentials were needed by the viewer. Chapter starts were 0, 1,745 and 3,280 frames. Unpaired and cross-device requests returned 404. Both screens lost access independently. During the smaller copy's preparation the manager reported 159 and then 325 of 5,400 frames across a screen switch. An earlier static message made this work look stuck. A separate narrow-window check keeps progress in view and preserves withdrawal and unpairing controls.

## Delivery, sound and pictures

- Original E was 64,519,048 bytes. The measured 720p copy was 21,422,770 bytes, a 66.8% reduction. The smaller file's SHA-256 was `6b79fbbe650f4ea3f5022aa9b737e82f1fed48488a10637b565834e7ca417644`. Different transcodes can have different encoded hashes. The service verifies the delivered file independently.
- Both streams start at zero, run for 180 seconds, and contain 5,400 H.264 frames at 30 fps in 16:9 with no rotation. Stereo AAC at 48 kHz matched by encoded packet hash and by decoding to float PCM. Peak magnitude was 0.880. This preserves the measured [interview alignment and quiet ending](listening-room.md), including existing pauses. Device speaker latency is unknown.
- Paired all frames at a 192 × 108 inspection grid using area scaling. Mean absolute error in the average of the three color channels was 0.52 out of 255 and the worst frame averaged 1.82. This comparison checks timing and content. It does not score full-resolution detail. The same twelve near-black frames at 482–493 occur while the station door opens. No new moving-shot freeze of one second or longer was found. The check excludes planned stills.
- Inspected four samples around every one of the 43 pictured sections and the ending. The photo interrupts the view of the speaker without cutting his sentence. The hinge between the pool and its wider view remains soft. The final night photograph closely follows the long sunset.
- **Listening assessment.** Auditioned the first statement, the move from the rushing water into quieter ambience and the last 17 seconds. The breath before “because” and the birds near the end are clear. The change in water texture around 75 s still feels abrupt. This is an agent assessment of selected intervals. Instrumented playback covered the full film.

## Checks after the first screening

An independent reading of the integrated TV entry points exposed two ways a family could lose access. A failed new cut hid the previous verified film from both TV actions. An HDMI owner who approved a guest and took 21 seconds to select a film could lose the screen while the receiver tab was hidden. The new clock-controlled test failed at that point on the original implementation. It now exercises publication before the receiver returns, no streaming before check-in, first use at 299,999 ms, normal expiry 20 seconds later, expiry of unused setup and revocation. The session cookie covers approval near the end of the code lifetime. A new code is still required after five minutes without approval.

Browser contracts in `tests/captions.spec.ts`, `tests/local.spec.ts` and `tests/tv.spec.ts` cover the older verified output, refreshing the local service link, a hidden receiver returning from setup and an unsuccessful delivery after changing the selected screen. These are separate from the earlier full-film measurements.

## Limits

The player emitted two waiting events in each run. Both used shared compute, with concurrent test activity. A complete decode and matching audio establish media integrity. They cannot establish smooth living-room playback. The independent control opened the same 720p bytes as a local file, with the browser offline, the same 1280 × 720 viewport and no TV UI. It ended after 181.75 s with 287 display drops and one wait. The difference from 457 drops justifies investigating delivery overhead and host load. Playback outside Heirloom also suffered, and the trials had different background loads. No single cause has been established. Browser measurements cannot confirm D-pad behavior, TLS setup or comfort on a household TV. There is no proof yet of a human choosing to rewatch the film.

## Recovering the manager in Studio · H43

The first Linux check on PR 43 stopped at **Activar Heirloom TV** after another library closed. The CI log lacked a response trace. A local instrumented run found two requests to the original manager on a single open. A regression count confirmed two probes under TanStack Start's development Strict Mode. A late answer can overwrite a newer result. The simple local sequence of 150 server closes and checks produced 150 expected “off” results. The exact order of the CI responses remains unknown.

Studio now permits one in-flight check in this component. Its local status and activation responses ask intermediaries and the browser to skip storage. The test waits for the other service to finish closing, then explicitly checks availability. A mismatched library still yields zero links.

A separate test showed that when the browser refused full screen, reopening the dialog left the owner without **Gestionar pantallas**. Both an immediate refusal and a delayed rejection after the close event must leave the original controls available. Check the dialog's live open state before hiding the manager. A real exit during a pending play must still leave the dialog closed. The updated Chromium export-to-TV journey and all 18 TV unit and service checks passed. This is a browser result, with no claim about a physical display.
