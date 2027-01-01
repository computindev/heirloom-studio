# Ver en familia

## Acceptance contract

| Journey | Observable result |
| --- | --- |
| Open a downloaded edition offline | A single Spanish HTML opens a manually selected MP4 through the native player. Watching needs no account, server, response or connection. |
| Choose what to share | A viewer can pause and mark the displayed position to keep or skip, revisit or delete individual marks, and optionally indicate a preference for this edition. Seeking and viewing alone create no marks. |
| Review and return | Only an explicit save downloads a small JSON with a format version, SHA-256 of the entire MP4, the selected preference and marked times. The viewer returns it manually. No names, footage, viewing history, free text, paths, identifiers of people or timestamps are included. |
| Open the response on a second device | The owner selects the same MP4, even renamed, and the response. Each mark seeks the native player to that time. A different edition, malformed fields or out-of-range times produce an explanation and leave existing work intact. |
| Protect voluntary drafts | Replacing a film or replacing unsaved marks requires consent. Closing with unsaved edits requests the browser's leave warning where supported. The page never writes to browser storage. |
| Use from a phone or keyboard | At a narrow viewport the player and actions fit. File choices and mark controls have accessible names, visible focus and native keyboard behavior. |
| Ownership | Marks are discussion prompts. Any resulting edit follows the existing owner's review and approval in Studio. |

## Family handoff

From the finished project in Studio download the MP4 and **Descargar visor familiar**. Give both files to the viewer. Open `ver-en-familia.html` in a local Chromium or Brave browser and choose the MP4. A separate response can be saved for each edition. Return only the chosen JSON manually. The owner opens the same viewer with the exact MP4 and chooses **Abrir respuesta**.
