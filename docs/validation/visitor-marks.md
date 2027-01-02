# Ver en familia

## Acceptance contract

| Journey | Observable result |
| --- | --- |
| Open a downloaded edition offline | A single Spanish HTML opens a manually selected MP4 through the native player. Watching needs no account, server, response or connection. |
| Choose what to share | A viewer can pause and mark the displayed position to keep or skip, revisit or delete individual marks, and optionally indicate a preference for this edition. Seeking and viewing alone create no marks. |
| Review and return | Only an explicit save downloads a small JSON with a format version, SHA-256 of the entire MP4, the selected preference and marked times. The viewer returns it manually. No names, footage, viewing history, free text, paths, identifiers of people or dates of viewing are included. |
| Open the response on a second device | The owner selects the same MP4, even renamed, and the response. Each mark seeks the native player to that time. A different edition, malformed fields or out-of-range times produce an explanation and leave existing work intact. |
| Protect voluntary drafts | Replacing an unsaved response requires consent, including after removing the last choice from a previously saved response. Saving that empty revision lets the viewer explicitly communicate a withdrawal. A new blank response cannot be downloaded. Closing with unsaved edits requests the browser's leave warning where supported. The page never writes to browser storage. |
| Use from a phone or keyboard | At a narrow viewport the player and actions fit. File choices and mark controls have accessible names, visible focus and native keyboard behavior. |
| Ownership | Marks are discussion prompts. Any resulting edit follows the existing owner's review and approval in Studio. |

## Family handoff

From the finished project in Studio download the MP4 and **Descargar visor familiar**. Give both files to the viewer. Open `ver-en-familia.html` in a local Chromium or Brave browser and choose the MP4. A separate response can be saved for each edition. Return only the chosen JSON manually. The owner opens the same viewer with the exact MP4 and chooses **Abrir respuesta**. To withdraw earlier feedback, open the old response, remove all choices, choose **Guardar respuesta retirada**, and deliver the new file to the owner as its replacement. Earlier copies remain in the hands of their recipients.

The first choice in the file picker is always made by the person holding the device. Notes stay in the open tab until an explicit download. Check that the download completed before closing, especially if the browser showed a save dialog. A browser or phone can terminate a tab without displaying its leave warning.

## Controlled evidence

Run `pnpm exec playwright test --config tests/visitor.config.ts` with FFmpeg and an H.264-capable Chromium installed. `PLAYWRIGHT_CHROME_PATH` can select the local browser binary. This configuration launches no Studio service. The fixture uses synthetic moving pictures and low-volume noise.

| Check | Observed result |
| --- | --- |
| Mobile and keyboard | Chrome 159 on Linux, 360 × 740 touch viewport. Tab focused the film picker. Space marked the paused playhead, each mark could be removed, and the controls fit the viewport. |
| Landscape and adjacent moments | At 667 × 375, the entire player and both mark actions fit together at the top of the page. Marking at 1.01 and 1.09 seconds produced visibly distinct times without scrolling. |
| Explicit withdrawal | After saving or importing choices, clearing them kept the draft protected on film and response switches. A second explicit download represented the withdrawal, opened with a clear recipient message, and left the original file readable. |
| Manual handoff | The recipient watched, marked, removed one mark, selected a preference and downloaded once. A new offline browser context opened the response with a renamed copy of the original film and sought to the same full-precision playhead value. Watching created no response. A preference alone could also be saved. |
| Privacy and errors | The exported JSON matched the four expected fields exactly. The page requested only its local document and blob media. Browser storage and cookies stayed empty. Changing one harmless byte in an otherwise playable same-length MP4 rejected the response. A damaged video, oversized or malformed response, injected fields and invalid times preserved the draft. Cancelling replacement kept it in the tab. |
| Viewing fallback | A simulated missing Web Crypto implementation and a file reporting a size above the cap allowed playback while disabling responses. |
| Finished film | Two offline browser contexts tested the provided Yellowstone editions. The first saved a 229-byte response for **La pausa** at 37.72 seconds. The second rejected it against **Más breve**, then sought to 37.72 seconds in **La pausa**. The desktop and narrow layouts were visually checked. |

## Limits and ownership

The viewer uses the browser's native MP4 decoder and saves its media playhead in seconds without rounding. Display labels show tenths. When two marks occupy the same displayed tenth, both labels show their exact saved times in seconds. Browser timing precision and codec support vary. Local playback needs a browser that can open the HTML as a page and access files on the device. Physical phones, physical transfers, assistive technology and unaided family use still need field validation.

SHA-256 is computed over the entire selected MP4. A byte-for-byte copy keeps its identity across renames. Re-encoding or changing metadata produces another edition. To bound browser memory, notes require a file of at most 256 MiB. Each response holds up to 100 marks, accepts at most 32 KiB of JSON and can express a preference for this edition or another. It identifies one edition. The owner can discuss which other edition the viewer meant. At the owner’s discretion, any subsequent edit goes through Studio’s ordinary version review.

## Recover the owner’s film beside the viewer

Adding viewing instructions made the actions above the recovery form taller on small screens. After a failed soundtrack, open **Guardar una copia privada** in Vista previa. Narrowing the page to 390 × 844 moved the entire backup panel out of view. The history path failed on GitHub and twice in the local browser. An added check reproduced the loss of the focused panel at that exact width.

A width change now follows the focused control only while the disclosure is open and contains focus. Ordinary height changes, scrolling, closed panels and other forms do not request a scroll. The recovery test preserves focus and the first choice through portrait, landscape and portrait again. Both history and single-edition backups reopened as editable projects with verified playback. All ten neighboring comparison tests passed with FFmpeg 6.1.
