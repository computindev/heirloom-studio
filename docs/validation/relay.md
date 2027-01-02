# One edition with two temporary TV permissions

## Acceptance contract · H40

A film owner wants two viewers to keep watching after Studio closes, and later wants to withdraw one viewer's permission. A trusted operator keeps a separate computer awake and runs the local manager for the owner. This experiment represents that computer with an independent process and private folder on the same machine. It uses only loopback, two separate browser profiles and one approved viewing edition. There are no accounts, remote administration, internet listeners, billing, providers or source archives.

| Step | Required observation |
| --- | --- |
| Prepare | The operator selects one finished viewing folder from the verified Studio export flow. Verify its manifest and media bytes in the new home before serving it. Detach Studio and the original package. |
| Grant | Each TV pairs under a distinct name and starts empty. The owner must choose a duration after selecting a TV. Changing the destination clears that choice. Distinct playback IDs and progress refer to one retained MP4 and one set of approved extras. |
| Watch | Both receivers decode video and seek with remote keys. A change in one position leaves the other alone. |
| Withdraw | During playback, use **Retirar** on A. A returns to an empty collection and cannot resume that stream. B can still play and resume. |
| Recover | With the service stopped and its media missing, restore the exact edition from an independent media backup made before withdrawal. Keep the current permission database and edition fingerprint. After restart A remains empty and B resumes. An ordinary restart also works without the backup or Studio. |

H36 gives a receiving household a permanent, independently playable folder. Here only the trusted operator gets the folder. TVs get temporary permission to stream through Heirloom. Withdrawal cannot retrieve a file already saved outside the service. This experiment cannot establish internet delivery, physical device support, operator trust or family preferences.

## Run a local screening

Use a trusted, single-user machine with Node 24 and installed dependencies. The local OS account controls the manager and can read the stored files. Use only a test edition approved for that operator to keep. Use the [existing export flow](../architecture/television.md#give-an-edition-to-another-household) and keep the resulting folder under the owner's control. The permanent-copy checkbox applies to the operator's handoff. Select the exact folder containing `pelicula.json`. Keep an independent private copy of that folder for recovery.

From the checkout, choose an empty private home outside Studio and the handoff, and two free ports. The command refuses a configured LAN listener. Keep the terminal running.

```sh
home="$HOME/Ensayo de TV"
edition="/path/to/approved-viewing-folder"
export TV_LAN_IPV4="" TV_OWNER_PORT=3280 TV_PORT=3281
node --import tsx scripts/relay.ts --home "$home" --edition "$edition"
```

1. Wait for both addresses. Close Studio and disconnect the incoming folder. Open **Pase temporal** in the operator's browser. Open the receiver URL in each of two separate browser profiles.
2. Choose **Vincular TV**. Match the six digits, give the screen a distinct name and choose **Autorizar pantalla**. Correcting a duplicate name leaves the code usable until its usual expiry. Use **Dar permiso**, check the destination and edition, choose 24 hours, 7 days or 30 days, then choose **Mostrar en**. Repeat for the second TV. Each change of destination clears the duration.
3. Start playback with OK. Use Left and Right to seek ten seconds. In the manager choose the first TV by name and select **Retirar**. Confirm the other TV keeps playing. Pause it and press Back.
4. Stop with Ctrl+C. For a normal restart use `node --import tsx scripts/relay.ts --home "$home"`. Reload the TV tabs in the same profiles and choose **Continuar** on the second TV.

This rehearsal accepts regular screens only. Their pairing lasts up to a year. Film access ends at the earlier of the chosen deadline or screen expiry. Existing Studio and receiving-household guest sessions work as before. In an older rehearsal with duplicate screen names, match the suffix shown on the TV and in the manager before changing access. New screen names must be distinct after Unicode normalization, case and whitespace comparison.

## Storage and recovery

- `media/` contains one approved viewing package. Import stages only its manifest and declared files. At every startup the service compares the manifest with the locally retained `manifest.sha256`, verifies each asset hash and checks file headers. The operator is responsible for selecting a trusted source. Integrity checks cannot establish authorship.
- `.relay/access.sqlite` holds the current TV permissions and progress. The existing TV service checks the requesting screen's grant before resolving each asset against the single verified edition. It checks the file's identity and timestamps against startup. A grant uses a separate random film ID. Expiry or withdrawal removes that grant and position. The operator retains the viewing package even after the last permission ends.
- To rehearse media loss, **stop the service** and move only `media/` aside privately. Leave the pin and latest database in place. Run the first command again with `--edition` pointing to the exact backup. It refuses to overwrite an existing media folder or accept a different edition. Disconnect the backup after startup. Check both TVs before granting anything new.
- A fresh import stores an explicit empty permission record before exposing the edition. If the first launch fails because a port is busy, free or change the port and retry without `--edition`. An existing home needs its pin and current permission record even before a media restore. The service refuses a missing database or empty permission table. This includes an older rehearsal that never saved any pairings. If initialization stopped partway through and the home cannot be verified, keep it separate and use a fresh home.
- Never restore a historical permission database. It could renew withdrawn access. If the latest state or pin is lost, isolate the old home, use a fresh private home and pair and authorize viewers again. When the trial ends, stop the service and remove its private home and disposable backups under the owner's retention policy.

## Controlled browser evidence

Run `pnpm exec vitest run tests/tv-copy.test.ts` and `pnpm exec playwright test --config tests/tv.config.ts tv-relay --repeat-each 2`. Use `TV_RELAY_TEST_PORT` to select the first of four free loopback ports (default 3270). Set `TV_PROOF_DIR` to a private directory for manager screenshots.

On Linux with Node 24.22.3, FFmpeg 7.1.5 and headless Chrome 159.0.8154.112, a synthetic, technically verified 15-second film with test tone, one cover and English captions occupied **1,242,648 bytes** including its manifest in each run. Two grants used one set of files. This logical byte count excludes the separate backup, permission store, fingerprint and filesystem overhead.

The source fixture shut down and removed its workspace and incoming package before pairing. Both TVs started empty, received separate one-day and seven-day grants, decoded video and sought independently. While both were playing, A lost its player. Its subsequent stream HEAD returned 404 and B's returned 200. B kept advancing. The backup predated both grants. After restoring only the media and again after restarting without a backup, A remained empty. B resumed in the same browser profile.

| Run | Retirar to empty TV A | B saved | B after media restore | B after normal restart |
| --- | ---: | ---: | ---: | ---: |
| 1 | 208 ms | 0.533 s | 0.553 s | 0.567 s |
| 2 | 832 ms | 1.200 s | 1.218 s | 1.233 s |

Times include browser input and polling. The resume samples are taken after the first decoded frame and a pause. The two runs give no performance guarantee. Inspection of the manager revealed a duration selector still visible on an already authorized TV. The corrected view shows its actual expiry. A clock-controlled test restored media at the first grant's expiry and retained only the second permission with its original end date. File tests covered missing media, a different edition and a damaged cover. Physical devices, network delivery, separate households and human validation remain open.

## Follow-up checks

The original manager preselected seven days, carried a 30-day choice to a different TV and offered a guest session whose permission disappeared on restart. A second pairing could reuse a name. Starting without the permission database silently replaced it. The revised browser test pairs both screens before granting either, corrects an equivalent name using the same pairing code, switches the destination after choosing 30 days and confirms that submitting a blank duration leaves both TVs empty. It then repeats the two-screen withdrawal and recovery journey.

Separate tests check that the relay declines guest approvals, disambiguates older duplicate names on both sides across restarts and refuses a missing permission directory, database or record. An invalid port after import left the explicit empty record available for retry. The tests assume a trusted local operator retains the current database. They do not establish rollback detection or off-site recovery.

## Short film in a recovered story

The operator imported only the second film of a two-chapter viewing copy. It was a 42 s public-domain park edit at 1920 × 1080 with 14 selected Spanish cues. Studio and its worker were stopped. A temporary delivery was detached before the first pairing. The operator kept an independent media copy made before either permission. The two TVs used separate profiles and the 390 px manager had no horizontal overflow.

On the first complete run, one MP4, cover, VTT and manifest totaled 17,671,758 bytes. The two profiles got distinct one-day and seven-day grants. Each received the same approved streams and could not fetch the other grant's files. Seeking, the 14 cues and the independent playback positions worked. Withdrawal stopped A in 1,818 ms. B continued and saved 13.133 s. Replacing only the missing media, then restarting normally, each restored B at 13.133 s. A stayed empty both times. No Studio workspace or import directory was created. No external requests or page errors occurred. This is a loopback experiment on a single Linux machine. The operator can retain an unencrypted copy indefinitely. No claim about an internet service follows.

## Shared TV service integration · 2 January 2027

On loopback, two Chromium profiles opened the same 1,242,648-byte synthetic edition under separate permissions. Each profile received HTTP 200 for its own movie, cover and approved English captions, and 404 for all three URLs belonging to the other profile. The manager showed the expiry of the selected screen's actual permission.

Withdrawal returned the first TV to its empty shelf in 826 ms. The second TV kept playing and saved 1.167 s. After a media-only recovery it resumed at 1.183 s. After a normal restart it resumed at 1.185 s. Both times the first TV's movie, cover and caption URLs still returned 404 and the second TV's returned 200. The two-household journey also passed, including playback after disconnecting the incoming shelf and adding a second edition with its own deadline.
