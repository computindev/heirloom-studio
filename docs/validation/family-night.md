# Noche en familia on a paired TV

JTBD 06 and 07 · Canonical journey steps 19–22 · [Living-room roadmap](../roadmap-tv.md)

From **Películas en casa**, choose **Noche en familia** with the remote. Press OK on two or more approved shorts in the desired order. Press OK on a chosen film to remove it. Each short uses the collection’s duration display. The total counts every selected frame and rounds up to the next whole second when needed. **Revisar programa** shows the numbered running order and total duration. **Empezar la noche** begins the screening. Back from the review returns to the selection.

During a screening, OK pauses or plays. Back or Down opens **¿Salir de la noche en familia?**. **Seguir con el programa** restores the frame and play or pause state. **Salir del programa** clears the selection and returns to the collection. The final film ends on a still screen with **Terminar** focused.

## Browser rehearsal

The baseline at `228da79` showed two approved shorts on **Películas en casa**. The remote walkthrough reached the collection and failed at the missing **Noche en familia** button.

The Linux rehearsal used Chromium 159.0.8154.112, Node 24.22.3 and FFmpeg 7.1.5 with a temporary library, loopback services and generated 15-second H.264/AAC shorts. The receiver and local manager exercised the same pairing and publication paths used for Studio exports.

| Check                 | Observation                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Choose the order      | The viewer removed and re-added a selection using the D-pad and OK. The review listed the two chosen films in the new order with a 0:30 total. A 64-character Spanish title and the start control fit inside the 5% safe area at 1280 × 720 and 1920 × 1080.                                                                                                                                                                                                                |
| Start and finish      | Both grants had an eight-second checkpoint. The first decoded picture on each film came within the opening two seconds. The request log contained only the two chosen MP4s. An unselected film on the shelf and an edition published during playback stayed out of the screening. The player loaded each chosen film’s approved caption language and cleared its completion checkpoint. After the last frame, the final screen stayed silent through another session check. |
| Back and retry        | Back opened an exit choice. Continuing a paused film restored its position within half a second. Leaving returned to the shelf and the next selection began empty. A failed MP4 request offered a remote retry for that same grant. A delayed successful permission response arrived after the viewer chose to leave. The TV stayed on the shelf and issued zero playback requests.                                                                                         |
| Withdraw              | The test held the permission check between two films, withdrew the upcoming grant and released the check. The TV showed a stopped program and issued zero playback requests for that film. Separate runs withdrew the playing film and the opener during the second film in a three-short program. Both removed the player and artwork on the next check.                                                                                                                   |
| Interrupt the session | A simulated tab visibility change during playback cleared the player, program and artwork. Disconnecting during playback cleared the program. Returning from either interruption required a new viewer choice. Unlinking during review returned to pairing. Browser storage contained no program data.                                                                                                                                                                      |
| Check ten minutes     | A separate selection-only case supplied exact frame counts through the session response. A 216-frame short showed 0:07 on the shelf, during selection and in review. Its running total showed 0:08. At 30 fps, 18,000 frames enabled review and 18,001 frames prevented adding the second film.                                                                                                                                                                             |

## Repeat locally

Use Node 24, FFmpeg, FFprobe and a Chromium build with H.264/AAC. Set `TV_PROOF_DIR` to an existing private directory to capture the shelf, selection, review at both sizes, exit, withdrawal and ending. The ordinary TV and Linux browser suites discover these cases in `tests/tv.spec.ts`.

```sh
pnpm exec playwright test --config tests/tv.config.ts tests/tv.spec.ts -g "family night" --workers=1
```

The rehearsal used a simulated remote on Linux. Physical TV viewing distance, remote hardware and family usability remain open for a household trial.

## Two films from a recovered story

I sent the [two approved films](notebook-followup.md) from the offline viewing copy to a second household. The receiver had only the two delivery folders. Its Studio project and FFmpeg paths were unavailable. A third, unpaired browser received HTTP 404 on both the film and the captions for each grant. The four authorized responses matched the four files in the viewing copy byte for byte.

The first run found three different clocks for one pool scene. After the correction, the shelf, the chooser and the review each show 0:07 for that 216-frame film. The review lists **El trineo de Irma** first, then **Junto al agua** even though the latest arrival was the pool scene. The total reserves 0:16 for 15.2 seconds of picture. I inspected the program review at 1280 × 720 and 1920 × 1080. Both thumbnails and the start button fit without scrolling.

I played them at normal speed with sound and Spanish descriptions. The final pass took 15,972 ms from OK, reached both ends and displayed six cue changes. Chromium reported 3 drops out of 240 and 4 out of 216 during image capture. The earlier uninterrupted playback reached both ends with zero drops. The first test then expected a direct return to the shelf. **Terminar** actually clears family imagery and leaves a separate **Volver a Heirloom** action. Two further runs verified that privacy step, both completed positions and a new selection from the shelf.

On replay I withdrew the opening film. Within 2,373 ms the receiver removed the player, captions and pictures. Its film and subtitle URLs returned 404. The second grant remained authorized and the receiver never requested a second playback of it. No non-loopback requests or browser errors were recorded. This tests a receiving browser, with the network and display still on one machine. A delivered copy remains in the recipient’s possession after revoking a TV grant.
