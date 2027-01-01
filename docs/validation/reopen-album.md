# Editing a local album again

In **Nuevo proyecto**, select a folder. **En la carpeta** counts supported files. **Para este montaje** counts the files selected for preparation. In a mixed album, switch between **Incluir fotos y vídeos** and **Usar solo los vídeos**. A photos-only folder must include its photos before you can continue.

After a successful local import Studio stores its folder identifier and an opaque version in this browser. Reopening the same selection in **Manual · sin conexión** includes the imported photographs. If the folder changed, this browser has no receipt or the user chose a different browser, Studio asks what to include. Changing the mode, folder or photo selection resets any permission to send samples. Google Photos still requires the separate limited-use declaration for Gemini. Family contributions keep their approved selection and credits.

## Reproduction

Run with the documented repository prerequisites and local Chrome.

```sh
pnpm exec playwright test tests/reopen-album.spec.ts --workers=1
pnpm exec vitest run tests/album-import.test.ts tests/google.test.ts tests/family-contributions.test.ts tests/agent-tools.test.ts --maxWorkers=1
pnpm typecheck
```

On 3fda6cf the photo box was selected immediately after importing a picture and a movie. Choosing the same folder after reload silently excluded its picture. The new tests check the saved photo setting, mode and consent for a mixed album of 1,000 photos and 150 videos, a videos-only edit, another folder, a photos-only selection and a replaced file. The [first step](album-start.md) check covers focus, the visible counts and the story picker on a narrow screen.

In a separate trial at 390 CSS pixels the 1,150 distinct files were selected in 1.099 s. The same browser reopened them after a reload, chose just the 150 videos and switched back to the complete album. A fresh browser needed a deliberate selection. The [restart trial](job-scratch.md) later reopened the last video after a hard stop. These times describe one Linux run with synthetic material.

The preview reads names and metadata of compatible regular files in one folder. It ignores links, music files and subdirectories. The server checks the version again at creation. Private contribution folders, temporary folders and unavailable or excluded folders never get the general preview.

While running the whole journey, an earlier upload sorted before the test videos. A fresh browser correctly waited for a choice about the photos, so the former Google denial check could never submit. The test now starts from a known video folder, verifies the enabled state and checks that both denial and cancellation keep that same folder. Five surrounding browser scenarios passed together, including a separately simulated successful Picker and Gemini request. No Google accounts or credentials were used.

Counts precede decoding and duplicate detection. A damaged file or repeated image can reduce usable material. The version covers the folder, its origin, filenames, device and inode, sizes, and modification and status-change times. The worker verifies the actual originals during preparation. Clearing browser storage removes the remembered selection.
