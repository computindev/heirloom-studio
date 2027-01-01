# Heirloom commercial model

## Proposal for Antonio

A family should be able to rediscover a voice, make a film and keep it for decades on equipment it controls. Charge once for a more convenient official desktop application and charge monthly for the work of bringing approved films to other households. Test **$59 once for Studio** and **$9.99 per family per month for Family**. Keep original-media backup as a separate offer. These prices are hypotheses, based on public rates and simulated usage. [Unit economics and editable model](unit-economics.md)

| Offer | What the family gets | Proposed commercial boundary |
| --- | --- | --- |
| Community | Local archive, ingestion, discovery, non-destructive editing, rendering, playback and independent export. Document user storage, local casting and self-hosting as their implementations become usable. | An open-source core with a meaningful offline workflow. The source license and distribution terms need an owner decision. |
| Studio | A polished official desktop build, convenient install and updates, advanced local creative tools and professional exports where they add value. | Test a $59 perpetual license to the purchased version. Define version support, upgrade terms and signed offline installation before selling it. |
| Family | Private cross-household viewing, TV/device management, approved-film sync and collaboration, with recovery of hosted films. | Start with a capped $9.99 household plan for finished films. Separately consent to and meter any future hosted AI. |
| Archive | Recoverable backup of selected full-resolution originals with inventory and verified restore. | Price per stored GB and copy, with transparent retention, restore and export terms. Select it explicitly. |

Current Studio supports independent local MP4 export, captions, portable project bundles and browser TV playback on the same machine or a trusted LAN. The TV receiver pairs to an exact verified export. Its per-screen media copy is a local implementation detail. Managed Family, Archive and the gift flow below are proposals. [Current state](current-state.md) · [TV architecture](../architecture/television.md) · [Portable projects](../portability.md)

## What Cap demonstrates

Cap offers full-quality local recording, an official commercial desktop binary at $29 per user per year or $58 once, and optional Pro at $12 monthly or an advertised $8.16 monthly equivalent on an annual plan. It advertises Cap Cloud, customer S3-compatible storage or Google Drive and a Docker self-host option. Its free distributed app is for personal use, with advertised cloud links of up to five minutes and 25 per month. Cap's comparison table and local-recording FAQ describe the free local recording entitlement differently, so the exact limit remains unclear. Public pages reviewed on 31 December 2026. [Cap home](https://cap.so/home) · [Pricing](https://cap.so/pricing) · [Self-hosting](https://cap.so/docs/self-hosting)

Cap's commercial terms cover its distributed binaries. For self-built versions, Cap's repository specifies AGPLv3 for most of the source, MIT for the listed capture crates and separate terms for third-party components. Cap also lets someone prepay Pro for a recipient to redeem. Heirloom can use the same broad pattern of local ownership, optional convenience and portable exits. An accumulating family library and shared household price need their own usage limits, economics and chosen license. [Cap commercial license](https://cap.so/docs/commercial-license) · [Cap source license](https://github.com/CapSoftware/Cap/blob/main/LICENSE)

## Storage and consent

| Option | Product status and responsibilities |
| --- | --- |
| Local filesystem and external disk | The local workflow uses family-controlled originals and an independent export. An external backup or portable bundle lets the family choose a second disk. The family supplies capacity, compute and recovery. [Portable projects](../portability.md) |
| NAS or family-owned host | Evaluate a mounted NAS for library and backup, and document the existing standalone LAN receiver. A cross-household self-host deployment needs its own access-control and recovery contract. The operator pays for equipment, electricity, bandwidth, maintenance, TLS and restores. [TV architecture](../architecture/television.md) |
| User cloud or S3-compatible bucket | Propose separate connectors for authorized selective import and explicit backup or delivery. The owner controls credentials, region and cost. A documented self-host deployment would also require an operator for HTTPS, jobs, backup and updates. Google Photos Picker currently imports only the selected files locally and keeps no refresh token. [Google Photos integration](../google-fotos.md) |
| Managed Family and Archive | Family covers approved streaming derivatives, deliberately shared captions and minimal operational metadata. The family keeps originals, master projects, indexes, embeddings, thumbnails and proxies local by default. Archive can back up explicitly selected originals separately. Heirloom pays for managed storage, delivery, access control, support and restore. |

For managed delivery, store one private derivative per approved version and format. Grant access to authorized viewers and devices separately. Playback grants can expire or be revoked. Use a revocation check on playback requests, or a measured expiry window for already-issued links. Verify private cache behavior, duplicate versions, recovery and expiry with controlled media. A restored media copy must be reconciled with the current revocation state before playback resumes. Cloud storage credentials never belong on a TV. [R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) · [Current television permissions and recovery](../architecture/television.md)

## Give a film to grandparents

1. A giver prepays a fixed term. A film owner separately approves the exact film version, recipients, captions and access duration. Checkout cannot authorize access to someone else's film.
2. Send a one-time redemption invitation with a short code option and no public film preview. The recipient accepts it into an account they control, pairs their TV and can ask a named family member for setup help. The payer handles receipts and refunds. The recipient manages their account and devices. The film owner can withdraw the grant and retains the original.
3. Before activation, let the giver correct an address or cancel within the disclosed terms. Show both parties the redemption deadline and plan end date. At term end, offer renewal only by affirmative consent from whoever will pay. Redemptions, grants and payments should tolerate retries without duplication.

Test time from gift payment to recipient consent, time to first successful TV playback, redemption and refund rates, support minutes and responsible-account recovery. The example model uses a three-month prepaid gift, 80% activation, 5% refunds, seven days to consent and three further days to first playback. These are editable assumptions. It reserves delivery for every unrefunded purchase, including gifts still waiting for redemption. Higher activation increases service delivered and uses more of that reserve. Prepayments create obligations until redemption, a lawful expiration or refund. Confirm payment terms and local gift rules before offering it. [Offers model](economics/offers.csv)

## Cancellation and durability

Local originals, projects, installed Community tooling and independent exports stay usable after Family cancellation or company shutdown. Before a managed term ends, give the owner the retention deadline, self-serve export and deletion controls, a clear read-only retrieval window and a route to restore the last durable export. The export should carry MP4s, optional captions, projects, asset references, provenance, version history, checksums and human-readable restore instructions. Archive cancellation also needs a tested full-original restore. Choose and test the retrieval window and delayed backup purge before publishing terms. Expired managed grants end viewing through the service. Owners need clear notice that a device revocation cannot retrieve a copy already saved by a viewer. [Portable project format](../portability.md) · [TV permissions](../architecture/television.md)

## Validation gates

At $59, Studio receives $56.99 after standard domestic card fees in this model, or $50.15 and $41.30 in 15% and 30% store sensitivities. At $30/hour, the web offer can fund about 98 lifetime support minutes before its modeled contribution reaches zero, after an illustrative $8 signing and update allocation. Installation conversion, upgrade policy, signing cost, tax and lifetime support determine the real margin. For Family, first validate a complete sharing and exit journey locally with controlled media. Before an authorized managed trial, confirm permission expiry, recovery, supported TV playback, and cost metering under resets and bursts. Measure willing-to-pay families, support minutes, retained GB, metered viewing per household, successful exports and TV playbacks. Change caps, price, or architecture only after observing where real behavior differs from the assumptions. [Offer calculations](economics/offers.csv) · [Family costs and trial budget](unit-economics.md)
