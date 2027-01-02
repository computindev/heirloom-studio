# Two accounts of one photograph

Inés remembers that everyone had eaten by the time a boat arrived. Mateo remembers the boat bringing bread for lunch. The organizer can keep both recollections alongside a single photograph and its source credit. Each narrator can later ask for their own words to be removed.

## From one home to another

1. Accept the original through **Nuevo proyecto → Aportes familiares** and create the local project. Its source receipt records who supplied the image and the permission for family use.
2. In **Clips → Aportes familiares**, choose **Descargar invitación para esta foto**. Give the invitation to the relative who has the same original. The invitation contains the project reference and the photo’s content fingerprint. Share the photo separately only if its permissions allow.
3. The relative opens the invitation in a browser without a network connection. They choose their local photo, see it after verification, enter a name and their own recollection, and approve storage in this project and its private backups. **Guardar mi relato para enviar** creates a small JSON file for the organizer. **Guardar mi ficha de retirada** creates a second, text-free file for the narrator to keep.
4. The organizer opens **Revisar una ficha recibida** under the photo, reads the proposed account, confirms its origin with the sender and checks the box to keep it. Repeat for another person. Each author appears below their own words. The project retains one photograph.
5. If a narrator sends their withdrawal file, review it under the same photo. Studio shows exactly whose words it would remove. The organizer can also choose **Retirar el relato de…** after hearing directly from that person. Confirming removes the name and text from this project’s notebook. A reference prevents an old return from bringing the account back. Recipients keep any copies they already hold.
6. Under **Guardar una copia privada**, choose **Incluir los relatos privados de las fotos y sus retiradas** to carry the accounts and withdrawal references into an unencrypted project archive. Original media, the original contributor’s credits and the dated notebook each have their own choices. On the CLI use `--include-photo-accounts`. On recovery, open **Clips → Aportes familiares** to read the accounts. A withdrawal also works in an edits-only recovery.

## What the files carry

The invitation uses a versioned photo-account slip limited to 8 KiB. The source digest and project ID tie new accounts to a particular invitation. The author may use a nickname of up to 80 characters and write up to 400 characters. Both returns and receipts can be read with a text editor.

The narrator’s withdrawal file contains a randomly generated key. The public return contains its digest, which is the account ID. The owner can match a delivered withdrawal to the exact account without including its contents or the key in project archives. A person in possession of a withdrawal file can request that withdrawal. Confirm the sender through the family’s own channel.

The owner reviews one return at a time. The server checks the current project, its photo catalog and the bytes of the accepted original. Equal returns leave the notebook revision alone. Reused IDs with different text, unknown permissions and mismatched photos fail. The notebook stores at most 128 active accounts and withdrawal references per project. Withdrawn entries retain only their ID, source digest and withdrawal marker.

A version 1 project archive may contain a `photoAccounts` array. The reader requires local-family provenance and a matching photo in the published catalogs. Older archives open normally. A Studio build that understands this optional field is needed to reopen a backup that includes it. The original receipt format remains version 1. A fresh project created from either the original or recovered media folder starts with its own notebook. The family can choose private accounts independently of the original source receipt. Compact chapter copies exclude the accounts.

## Repeat the checks

- `pnpm exec vitest run tests/family-contributions.test.ts tests/years.test.ts --maxWorkers=1` exercises the contracts for original rights, story consent, verified bytes, duplicate and changed returns, stale edits, private export, independent withdrawal and offline recovery.
- `pnpm exec playwright test tests/two-accounts.spec.ts --workers=1` exercises the offline invitation, declined and accepted stories, default and opted-in backups, recovery, a narrator’s withdrawal slip and the owner’s direct withdrawal. Set `HEIRLOOM_ACCOUNT_PROOF` to save the invitation, owner review, backup, recovery and cancelled-reimport screenshots with a machine-readable result.

## Controlled rehearsal

Two independent offline Chromium contexts used the same 1800 × 2710 photograph of a seaside village. The image is the repository’s licensed Unsplash demo JPEG `1516483638261-f4dbaf036963.jpg`, listed in [the license inventory](../reuse.md). The two narrators, the boat story and the source credit in this rehearsal are fictional.

A different photograph kept the story form closed. Both tellers then matched the intended original, supplied conflicting accounts, approved private use and saved their own withdrawal files. The recipient cancelled the first review before returning to accept each story. A repeated return produced a neutral confirmation and kept the two rows intact. Neither disconnected teller made a network request.

The ordinary backup omitted the accounts. A separately approved private backup restored both accounts with one byte-identical JPEG. Its source SHA-256 was `c8e2d7f5feb561c373fc3e3ef2b35d876dfd99f83cda340d867c0fb0c78404e3`. The three-second calibration film contained 90 frames. The restored project accepted Inés’s withdrawal and kept Mateo’s words. Removing Mateo’s account in the original project left Inés’s words there.

The phone-width invitation showed the whole portrait without cropping. The owner’s photo panel kept both short accounts legible at 390 pixels. Visual review led to clearing an obsolete consent prompt, toning down the withdrawal buttons and identifying each narrator beside their words. Automated checks also covered a changed original, disputed source rights, text-free withdrawals, a backup racing a withdrawal and recovery into a fresh offline workspace.

This rehearsal used one Linux host and generated calibration audio. Family comprehension, native phone attachment viewers and physical transfers remain open for a willing household.


## Withdrawal when a photo leaves the current catalog

An earlier approved edition may be the only place a photo appears. Reimport can also leave the catalog empty if the organizer cancels. In both situations **Clips → Aportes familiares** lists the previously accepted accounts under **Foto anterior**. The organizer can review a withdrawal slip or remove the named account directly. An invitation for new words still requires a current, verifiable photo.

Two regression cases reproduced the original failure before the fix. In the first, cancelling a real reimport left the notebook inaccessible. In the second, a valid edits-only archive restored two accounts of photo A from its first edition, while the current edition contained only photo B. The owner panel previously returned neither account.

The regression runs remove one account under the current notebook revision and reject a stale revision, a mismatched photo reference and an attempt to add new words to a missing photo. The cancelled project finishes its retry. The restored project stays edits-only throughout. A separately approved archive of each contains one text-free withdrawal reference and the second narrator’s original words. The browser exercise also cancels reimport and withdraws the remaining account from **Foto anterior** using the narrator’s own slip.

## Late arrivals and corrections

An independent rehearsal found that adding a single space to a downloaded story hid the withdrawal button. It also found that the organizer could accept a late account after the sender had already requested its removal. A separate issue concerned an invitation sent before restoring the project as a new copy.

- Keep the offline invitation open. Download a return, edit the text and try the withdrawal button again. The page keeps a separate withdrawal for each saved wording under its file code until the tab reloads or closes. Re-entering the same normalized name and words reuses the return. An edit clears consent before saving. There is no browser storage or remote recovery of those receipts. Download them before leaving the page.
- Return the withdrawal first. The organizer can confirm the code directly with the narrator and register the request for the selected photo. This stores only a withdrawal reference. Cancelling keeps the choice open. A known account must be presented for review before it can be removed. A missing or mismatched current photo, a full notebook and a stale decision are rejected. The ordinary withdrawal of an existing account still works when the original is offline.
- Open an earlier recovery with both accounts. Previously made copies can still contain the words. Reapply the withdrawal to those copies as appropriate. Studio restores as a new project, so issue a new invitation for any outstanding returns. A late file for the old project keeps its text out of the review.

In the browser trial Inés changed her words after downloading a return. Her first withdrawal still matched the first story. The organizer cancelled an early withdrawal, inspected the incoming words without saving them, then registered the request and tried to add the story again. The words no longer appeared. Mateo’s separate account and the one previously approved account on the other project retained their own decisions. Both withdrawal paths warn about old copies. The test uses two fictional accounts of one demonstration photograph at phone and desktop widths. No human narrator was involved.
