# A family film worth replaying

Heirloom should help a family rediscover a voice, a ritual or a place, turn it into a film they can direct together and keep it independently for years. A strong signal is a family voluntarily playing the story again. We have no human evidence of that yet. Measure time to a playable export, recovery and reuse with controlled local trials. Personal viewing history stays private.

## Evidence through 31 December 2026

Main includes [the first film](https://github.com/computindev/heirloom-studio/pull/18), [portable projects](https://github.com/computindev/heirloom-studio/pull/19), [the interrupted-screening fix](https://github.com/computindev/heirloom-studio/pull/20), [listening controls](https://github.com/computindev/heirloom-studio/pull/21) and [recurring occasions](https://github.com/computindev/heirloom-studio/pull/22). The current viewing trial is tracked in [the ledger](../autonomous/execution-ledger.md). No open issues, closed standalone issues or competing PRs surfaced in the initial GitHub search. The first 17 PRs cover local editing, optional providers, the Mac launcher and TV output. Start from the [original scope](../spec.md), [reuse map](../reuse.md) and [test record](../verification.md). The repository has strict TypeScript, Prettier, Vitest and Playwright. No separate lint task was configured.

| Job and value | Working path and evidence | Gap that matters |
| --- | --- | --- |
| 01, 04, 11 · Rediscover a forgotten moment | Clip search matches text, speech and recorded signals inside one project. [PR 16](https://github.com/computindev/heirloom-studio/pull/16) | [Year review](rediscovery.md) offers correctable dates, opt-in Home suggestions and local birthday cuts. The [museum test](../validation/decade.md) required owner evidence. No inferred identities or cross-library matching. |
| 02, 03 · Make a first film and preserve its voices | Local FFmpeg and Bloodshot 0.1.1, stills, original sound, optional local speech detection, [dialogue controls](../conversaciones.md). A 12 s synthetic cut became a 14.5 s cut with three recognizable Spanish lines. | [Five three-minute cuts](../validation/listening-room.md) used a 230-item upload and a voice under a photo. Improve the turn in the middle. Test family preference. |
| 05 · Direct and reverse an edit | [Chat](../director.md), [MCP and CLI](../agentes-cli.md) share the same proposed edit. Quick comparison uses proxies. | The export kept scene two in sync. A photo chosen by file proximity may be unrelated. The follow-up tested matching photo numbers in manual and conversational editing and undo. |
| 06, 07 · Watch together or from another home | [Browser TV](../architecture/television.md) pairs an independent receiver with the local Studio. Grant one version, opt into subtitles and resume or withdraw. [Two-screen evidence](../validation/living-room.md). | Loopback by default. A household LAN needs TLS setup. No managed delivery between homes, physical device or three-metre result yet. |
| 08, 10 · Contribute and continue a story | Approved revisions can be compared and recovered as proposals. | Add a chapter without overwriting prior versions. A relative's story needs attribution and explicit permission. |
| 09, 12 · Keep ownership without administration | Local media, SQLite checkpoints, exportable MP4, SRT and WebVTT. Google Photos copies just the approved selection. | [Recovery](../validation/offline-project.md) worked in independent offline libraries. Test future versions on hardware. Public source alone does not grant an open-source license. The owner must choose the license. |

## Working constraints

The development machine has a four-core CPU quota, 16 GiB memory and initially 22 GiB free disk. No GPU device was visible. FFmpeg, ffprobe, MediaInfo, ImageMagick, local Whisper and Chromium are available. Use a single large rendering job at a time and separate workspace roots. Real Apple devices, family feedback and live OAuth or paid model calls remain separate verification tasks. Test only with controlled fixtures or individually licensed media, without third-party music.

TanStack Start and Query own the human surface. Typed commands in Effect enter a local SQLite queue. A renewable 15 s lease, unique attempt and per-asset cache support interruption. The deterministic 30 fps edit feeds the renderer. Preserve that boundary for tools and conversational direction. Keep optional model credentials server-side. No source upload, tracking or recurring jobs are implied by these tests.

## What to prove first

Start with the [execution ledger](../autonomous/execution-ledger.md). Each entry links a user outcome, existing behavior, failure case, implementation and evidence. Apply the [29 Impatient Programming rules](https://impatientprogramming.org/rules/) through small reviewed merges, an executable example before changing behavior, independent inspection and a usable demonstration. Record disagreement between metrics and creative judgment. Human feedback remains a separate result.
