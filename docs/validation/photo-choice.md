# More photographs around a recorded reaction

“Make it more intimate, include more photographs and keep the original voice in the second scene.”

In a local Yellowstone edit, the second scene showed visitors reacting as the crowd waited. A previous proposal cut to a vertical steam photograph for 36 of the shot’s 73 frames. It also placed an aerial view over a bubbling pool and a roadside group over distant wildlife. The source audio continued through each switch. The picture comparison exposed the interruptions.

## How the Director chooses

For a film-wide request, the Director first looks for two or more consecutive, full-length four-second photographs in a single act. An unused picture must fall between two of them in album order. Local brightness samples help choose a detail that avoids a near-copy or a larger change of light than the original join. Older albums can fall back to order when samples are missing. Each changed run keeps its start and end frames, with at least 72 frames per still. The opening and closing holds keep their duration. A marked gesture, protected shot, custom trim or music pause breaks the run.

The Director adds up to three photographs. If it finds a place among the existing stills, all video pictures stay as edited. Otherwise it can try a centered illustration over an eligible live recording of at least 144 frames. It keeps indexed exchanges, music pauses and recordings singled out for a mix adjustment in the request visible. The choice uses the nearby available photos and local image samples when present. If no picture qualifies, the proposal reports that part of the request as unfulfilled.

An editor can still choose a numbered photo and scene, request a photograph over an audible voice, or ask to expand a photo sequence. The existing rules for selected voice illustrations are described in [Three director requests](director-phrases.md).

## Replay on the 230-source album

The exact English request went through the local planner, proposal validator and timing checks on the original voice edit and a newly indexed voice edit. Both proposals last 5,400 frames at 30 fps. Scene two starts at movie frame 120 in both.

| Starting edit            | Shots before and after | Scene two source frames, end exclusive | Added catalog photos with movie start and hold in frames   |
| ------------------------ | ---------------------- | -------------------------------------- | ---------------------------------------------------------- |
| Original voice edit      | 39 → 42                | 516–589                                | 30 at 654 for 79, 111 at 1,896 for 75, 132 at 2,285 for 75 |
| Newly indexed voice edit | 36 → 39                | 266–722                                | 16 at 657 for 75, 70 at 1,397 for 79, 111 at 2,222 for 75  |

In both proposals every video retained its source range, movie start, microphone and music-pause choices. No photograph covered a recording. The new voice index had already selected the longer exchange before the photo request.

I compared each chosen still with its two immediate neighbors. The newer edit moves from people picnicking to spectators seated at Daisy Geyser and then to a crowded boardwalk. Both edits place a portrait-oriented Beehive Geyser photograph between a lodge-window view and a group watching another geyser. The choice connects subjects, although the change of aspect ratio remains visible. The older edit’s bear-spray rental sign is legible but draws attention away from the people. These public-domain images come from distinct visits. The samples describe brightness and composition and cannot verify where people were together or what they saw. [Daisy Geyser](https://npgallery.nps.gov/AssetDetail/92136d1f-b3b4-4bbc-879b-b703aa3407ee) · [Beehive Geyser](https://npgallery.nps.gov/AssetDetail/dc92bbaa-1dd8-b71b-0b6c-ba3a46976433)

## What changed on screen

The first row is a second proposal against the earlier saved cut. Its original exported revision still shows the steam overlay. The second row was approved in the browser. An independent run produced the same picture and microphone decisions as the approved timeline. Each inserted photo has its own interval. The first shows a family with a map at Fishing Bridge Visitor Center. The other two show the Daisy and Beehive geysers. Each survives the act transitions without losing any frames. The score is quieter under the recordings, and the complete reaction stays in view. The recording still includes a cough before the last short reply.

Both three-minute MP4s played through offline. Inspection covered all cuts, both ends and the full soundtrack. Active microphones kept matching source timing. Silent tracks cannot establish audio sync. See [outdoor listening](outdoor-voice.md) for the hashes and sound levels of G and H. Additional synthetic color plates passed through the finish filters at 30 fps. They kept all 75 frames of an inserted still and all 72 frames of the shortest supported automatic overlay. A family’s preference remains unknown.

## Combining instructions

A trim after a named microphone change once made a general photo request cover the same shot. Six failing cases reproduced this in the local planner, including a non-overlapping slip, both sides of a rolling edit and the English phrase “Remove the photo from shot 1”. A timing change now follows the named recording in its own position. An explicit illustration is still available. No other microphone is enabled to make space for a photo.

Repeat the parser checks with `pnpm exec vitest run tests/agent-intent.test.ts`. Include a marked gesture, muted and unused recordings, a photo already in use, a saved title and an earlier removal. Compare a manual numbered illustration with the whole-film request and inspect both sides before approval.
