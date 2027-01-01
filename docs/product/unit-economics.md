# Heirloom unit economics

**$9.99 per family per month is viable in the modeled local-first baseline.** A typical mixed cohort at 1,000 paying families contributes **$8.43 per family per month** before fixed overhead. A large library, costly delivery, heavy support or managed AI can turn a profitable household into a loss. Take these as planning figures. No customer usage, sale, provider invoice, live paid API or managed-TV trial backs this estimate. [Commercial proposal](commercial-model.md)

## Edit and reproduce

Edit the USD rates, cohort sizes, scenarios and assumptions in [unit-economics-inputs.json](economics/unit-economics-inputs.json). Run these commands from the root of the repository using Python 3.10 or newer. The calculator uses the standard library and runs offline.

```sh
python3 docs/product/economics/compute_model.py
python3 -B -m unittest discover -s docs/product/economics -p 'test_*.py'
```

The calculator writes [cohort results](economics/unit-economics-results.csv), [break-even thresholds](economics/break-even.csv) and [Studio, Archive and gift results](economics/offers.csv). Open the CSVs in a spreadsheet and filter by scenario, cohort, size and channel. To keep two results side by side, use `--inputs <path-to-copy>` and `--out <folder>`. Use fractions from zero to one for uptake, mix, and app fees. Storage bitrate and hosted encoding adoption are independent inputs. When changing adoption, adjust the stored bitrate multiplier to reflect the expected mix of old films and delivery formats. The JSON and [calculator](economics/compute_model.py) hold the editable assumptions and formulas. The CSVs are reproducible outputs.

## Baseline and thresholds

One paying family covers multiple households and devices. Viewing counts across all viewers. One approved 2–5 Mbps streaming file per current film version is shared by its grants. The 35% light, 55% typical and 10% heavy mixed cohort pools usage before any provider allowances. The baseline is R2 Standard delivery, one independent B2 recovery copy, paid Cloudflare Workers and local encoding. Family data and product design assumptions are synthetic. The local TV behavior that copies each grant's file would need a different storage estimate if used for managed delivery. [Current local TV design](../architecture/television.md)

| Assumption per paying family | Light | Typical | Heavy |
| --- | ---: | ---: | ---: |
| Retained approved minutes in snapshot | 30 | 180 | 900 |
| New approved minutes per month | 15 | 60 | 240 |
| Raw watched minutes per month | 90 | 480 | 2,400 |
| Average stored and delivered bitrates, Mbps | 2 | 3 | 5 |
| Hot GB in baseline | 0.495 | 4.455 | 37.125 |
| Delivered GB with 15% overfetch | 1.55 | 12.42 | 103.50 |
| Support contacts per month at 15 minutes and $30/hr | 0.03 | 0.10 | 0.30 |
| Invite and service emails per month | 5 | 15 | 60 |

| Paying families | Monthly vendors, light | Typical | Heavy | Mixed | Mixed web contribution | Mixed web margin |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | $6 | $16 | $119 | $21 | $841 | 84.1% |
| 1,000 | $37 | $138 | $1,013 | $186 | $8,428 | 84.4% |
| 10,000 | $160 | $1,346 | $10,431 | $1,839 | $84,302 | 84.4% |
| 100,000 | $1,909 | $13,743 | $104,605 | $18,690 | $842,721 | 84.4% |

Vendor spend covers storage, delivery, recovery copies, API requests, database, queues and email. Contribution deducts vendors, support and collecting payments from gross. At 1,000 families, full web variable cost per family is $0.92 light, $1.55 typical and $3.92 heavy. For the mixed cohort, the minimum price to cover modeled variable costs is $1.25 web, $1.06 at a 15% store fee and $1.29 at a 30% store fee. Taxes, FX, refunds, disputes, acquisition, negotiated commitments, compliance, general engineering, incident response and region-specific costs are outside these baseline figures. Set fixed overhead and added authentication, diagnostics, abuse or moderation costs explicitly when budgeting.

| Mixed cohort break-even at $9.99 | Web | 15% store fee | 30% store fee |
| --- | ---: | ---: | ---: |
| $5,000 monthly fixed overhead | 595 families | 660 | 822 |
| $25,000 monthly fixed overhead | 2,963 families | 3,291 | 4,100 |
| $25,000 overhead, older libraries with backups and restores | 3,775 families | 4,323 | 5,837 |

At 1,000 families, baseline mixed web contribution can absorb another 16.86 support minutes per family per month at $30/hour before variable contribution reaches zero. This headroom is before fixed costs. The last row uses the editable age mix and recovery case. The calculator searches whole paying-family counts and reports the first count covering overhead. Pricing tiers and pooled quotas can produce jumps. Additional accounting required for cash flow includes free users, trials, churn, price discounts, bad debt and annual prepayment.

## What changes the answer

| At 1,000 paying families | Heavy web margin | Typical web margin | Interpretation |
| --- | ---: | ---: | --- |
| Baseline R2 with B2 recovery | 60.7% | 84.5% | Local encoding and one approved copy with one recovery copy. |
| B2 origin with independent R2 recovery | 60.8% | 84.5% | Similar at these usage levels. Young libraries, bulk export and replication raise the share of billable B2 transfer. |
| Stream with B2 recovery | −5.0% | 70.6% | Includes native encoding, capacity for pending uploads and common control costs. |
| Local encoding plus hosted text and speech recognition | 17.5% | 78.1% | Heavy margin falls to −5.9% with a 30% store fee. |
| Hosted transcode, one HD output | 33.1% | 75.9% | Usage tiers apply to outputs. |
| Hosted transcode, one SD and two HD outputs | −16.3% | 64.7% | Assumes 2.5× aggregate storage bitrate for the ladder. |
| $0.09/GB added to R2 baseline | −32.5% | 73.3% | Illustrative metered delivery, $9.32 extra per heavy family. |
| R2 after 24 months at steady new-film pace | 9.7% | 76.6% | Typical storage and recovery grow from $0.11 to $0.91/family. |
| Stream after 24 months at steady new-film pace | −262.2% | 5.4% | Typical media alone reaches $7.77/family with reserved upload capacity. |

Each $0.01/GB of delivery cost adds about $1.04 per heavy family. The $0.09/GB example comes from an AWS S3 pricing illustration. AWS applies regional rates, monthly account allowances and tiers. The table deliberately treats this as an editable stress rate. Stream plus hosted AI yields −48.2% heavy web margin even on the original storage snapshot. A managed provider therefore needs real TV compatibility or support savings to justify its cost. [AWS S3 pricing](https://aws.amazon.com/s3/pricing/) · [AWS transfer terms](https://aws.amazon.com/ec2/pricing/on-demand/#Data_Transfer) · [Stream pricing](https://developers.cloudflare.com/stream/pricing/)

In the age cases, monthly new minutes accumulate across the chosen distribution of paid family ages. Apply the number of versions and both storage caps to each age group before averaging. For example, half of light families at six months and half at sixty months store an average of 165 minutes under a 240-minute limit. Extra retained versions, staging window, upload attempts, read and queue retries, restore size and recovery labor are editable. The snapshots proxy a stable month. R2 averages account-wide daily peak storage and B2 averages byte-hours, so bursts, first-month uploads, lifecycle policies and recovery peaks can change the bill. At 100,000 families the baseline mixed download rate averages 5.47 Gbps. All-heavy averages 31.94 Gbps, so a peak of 3.13× average reaches R2's default 100 Gbps download cap. D1 requires at least 51 mixed or 200 all-heavy 10 GB databases by capacity alone at that size. Separately verify write throughput, concurrency, partitioning by family, provider account ceilings and delivery approval. [R2 limits](https://developers.cloudflare.com/r2/platform/limits/) · [D1 limits](https://developers.cloudflare.com/d1/platform/limits/)

## Cost meters and primary sources

Public USD rates were reviewed on **31 December 2026**. Confirm rates, intended use, data terms and regional availability before making commitments.

| Meter | How the model prices it |
| --- | --- |
| R2 Standard | $0.0185 per GB-month for new or rejoining pay-as-you-go from 1 January 2027. Earlier subscriptions stay at $0.015 until 15 March 2027. Standard includes 10 GB-month, 1M Class A writes and 10M Class B reads pooled per account. Extra writes are $4.50/M and reads $0.36/M. The model rounds GB-months and millions of operations up before allowances, uses decimal GB and gives authorized direct transfer zero charge. Connected services can add costs. The planned API/paid Developer Platform video path needs terms and device verification. [R2 pricing](https://developers.cloudflare.com/r2/pricing/) · [Cloudflare terms](https://www.cloudflare.com/service-specific-terms-application-services/) |
| B2 Standard | $0.00695/GB per 30 days, 10 GB free once per provider account, direct transfer free up to three times average stored bytes, then $0.01/GB. Assumes ordinary PUT/GET. B2 origin assumes new approved bytes are read from B2 for independent R2 recovery, sharing the 3× transfer allowance with playback. At 1,000 light families this adds $2.48/month. Change `b2_recovery_copy_transfer_fraction` for dual upload or a verified free transfer path. R2 or Stream origin uses B2 recovery. [B2 pricing](https://www.backblaze.com/cloud-storage/pricing) |
| Stream | $5 prepaid per 1,000 stored minutes, plus $1 per 1,000 delivered minutes. Storage rounds each film to the second in the average-film estimate and includes pending-upload reservations. Charges use each viewer's billed minutes including buffering and repeat plays. Uploaded HLS/DASH playback uses four-second segments. Measure seek and preview waste, as 15% overfetch is a planning factor. The built-in encoding and delivery replace MediaConvert and the per-segment Worker in this scenario. [Stream pricing](https://developers.cloudflare.com/stream/pricing/) |
| Size and requests | 1 Mbps for one minute is 0.0075 decimal GB. The model adds 10% for storage and 15% for delivered minutes and bytes, with ten origin reads per billed minute and ten writes per new minute plus twenty per family. The read retry factor adds requests. Increase delivery overfetch when retries also increase transferred bytes. Measure segment or range size, read fan-out, buffering, retry waste, manifests and bitrate on actual devices. For multiple variants, use summed stored bitrate and weighted watched bitrate. |
| Control plane | $5/mo Workers Paid with 10M requests and 30M CPU-ms, then $0.30/M and $0.02/M respectively. Assumes 5 ms per call. D1 includes 25B read rows, 50M writes and 5 GB, then $0.001/M reads, $1/M writes and $0.75/GB-month. Queues include 1M operations, then $0.40/M, typically write, read and delete per job with retries separate. Time Travel is 30 days on Paid. Preserve offsite recovery data under different access controls. [Workers](https://developers.cloudflare.com/workers/platform/pricing/) · [D1](https://developers.cloudflare.com/d1/platform/pricing/) · [Queues](https://developers.cloudflare.com/queues/platform/pricing/) · [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) |
| Email | Resend Free has 3,000/month and 100/day. Pro has 50,000/month at $20, then $0.90 per started 1,000 extra when pay-as-you-go is enabled. Auto mode switches to Pro on either free limit. A forced Free row above limits is flagged as infeasible. A burst takes modeled 100-family mixed vendor spend from $20.88 to $40.88. High-volume Pro extrapolations need a quote and deliverability agreement. [Resend pricing](https://resend.com/pricing) |
| Transcoding | Local by default with a $0 usage invoice to Heirloom. MediaConvert Ohio Basic starts at $0.0075/normalized minute up to 100k, then $0.0053 to 1M and $0.0038 to 20M. Above that, the model uses the first-tier rate as an editable conservative planning rate. AVC single-pass 30 fps normalizes one HD at 2× and one SD plus two HD at 5×, with a 10-second minimum per output. Set adoption and additional storage/transfer inputs before treating this as a full hosted workflow. [MediaConvert pricing](https://aws.amazon.com/mediaconvert/pricing/) |
| AI | Baseline local or user-paid BYOK bills Heirloom $0 for inference. Optional hosted Gemini 3.5 Flash-Lite text at $0.30/M input and $2.50/M output plus AssemblyAI prerecorded STT at $0.21/h costs $0.14/$0.64/$4.32 per light/typical/heavy adopter. Uses 20/75/300 turns, 2k/3k/8k input and 500/800/2k output tokens per turn, and 30/120/600 minutes of speech. Visual analysis and repeated scans need separate budgets. [Gemini pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) · [AssemblyAI pricing](https://www.assemblyai.com/pricing) |
| Payments | Domestic web payment is 2.9% + $0.30 per successful card payment, plus 0.7% Billing for Family. At $9.99 the modeled monthly fee is $0.65964 per family before invoice rounding. Store cases replace web fees with editable commissions. Apple describes 15% for eligible Small Business and standard proceeds of 70% in year one and 85% after one paid subscription year. Associated-developer proceeds and the $1M threshold matter. Google Play program, region and billing terms vary. [Stripe](https://stripe.com/pricing) · [Apple Small Business](https://developer.apple.com/app-store/small-business-program/) · [Apple subscriptions](https://developer.apple.com/app-store/subscriptions/) · [Google Play](https://support.google.com/googleplay/android-developer/answer/112622) |

Studio local rendering uses the family's equipment, disk and electricity. In the current manual BYOK director, selecting Gemini or OpenAI and authorizing a turn sends text and bounded editing structure. Sensitive material typed into a prompt follows it. The OpenAI route already selects `gpt-6.1-terra` and has mocked transport coverage. At $1/M input and $5/M output, the same workloads cost the key owner about $0.09/$0.53/$5.40. Live access, replies and invoices depend on the account. The separately authorized Automatic Gemini route can send frames, clip audio, transcripts and assembly data. Free Gemini terms describe product improvement and human review and explicitly warn against submitting sensitive or personal information. Paid terms also describe limited-period logging for abuse and legal obligations. Check permitted use and retention before any family-data trial. [Director](../director.md#usar-tu-propia-clave) · [Automatic Gemini](../google-fotos.md#qué-viaja-y-qué-se-guarda) · [OpenAI Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) · [Gemini terms](https://aistudio.google.com/docs/terms#data-use-unpaid)

## Spend and exit gates

- **Local trial.** Test creation, playback, permission revocation and portable restore on controlled fixtures at $0 provider spend. A separate authorized cloud trial is needed for network, cost and managed recovery evidence.
- **Paid pilot candidate.** Cap a proposed 100-family pilot at 8 GB and 240 approved retained minutes per family, plus 60 new output minutes and 4 GB intake per month inclusive of retry attempts. At 5 Mbps with 10% overhead, 8 GB binds at about 194 retained minutes. Allow up to 0.25 GB staging per family, 1,000 billed viewing minutes per month across devices, and 30 emails per family plus pooled limits. An all-heavy capped case estimates $45.58 vendor expense for 800 GB approved, 25 GB staging, 802 GB recovery, paid email and two 8 GB restores. That leaves $4.42 before a hypothetical $50 trial ceiling. Account for payment and labor separately. Pause new uploads and invites before the forecast exhausts headroom. Set explicit pooled ceilings for bytes, email, reservations, retries and restores. Reconcile actual invoices before widening eligibility.
- **Cap behavior.** Reserve metered capacity before admission, expire unused reservations, and stop new background work before it can spend above the ceiling. Reaching storage or upload caps pauses new approvals while existing films remain playable within delivery allowances. When the delivery cap is reached, show the reset time and how an owner can play the local export. Keep deletion, revocation and a separately budgeted owner export and restore path accessible. Surface provider unavailability and avoid an automatic paid fallback.
- **Hosted AI candidate.** If separately approved, test a separate envelope of $0.50 per family and $50 pooled monthly for 100 families. The gateway should reserve worst-case token and media spend before dispatch and reconcile against reported usage. Require consent for the specific provider, payload and job. At the ceiling, pause remote work and keep the local director available. This optional allowance sits outside the $50 delivery pilot budget.

## Archive price and restore risk

Archive sizes, placement, monthly base and per-GB prices, annual restore frequency, restore labor and target margin are editable. The illustrative two-copy offer carries a $1.99 base plus $0.033 per GB each month. Storage is charged at marginal list without account allowances. Assume one full B2 restore a year, 30 minutes of staff time at $30/hour, and average B2 storage in the restore month equal to 10% of the original set. The low average tests a seed or cancellation month with reduced free transfer. Other operational costs are configurable. The default excludes taxes, acquisition, extra restore requests, and temporary space or bandwidth beyond the stated provider rates.

| Two independent copies | Test price | Standalone web floor, approx. | Same Family invoice floor, approx. | Standalone web contribution at test price |
| --- | ---: | ---: | ---: | ---: |
| 100 GB | $5.29 | $4.31 | $4.00 | $0.95 |
| 500 GB | $18.49 | $15.11 | $14.80 | $3.26 |
| 2,000 GB | $67.99 | $55.62 | $55.31 | $11.93 |

At 500 GB, B2 plus R2 storage costs $12.725/month before recovery. With 50 GB average B2 storage, restoring 500 GB costs $3.50 in transfer plus $15 labor. At 25 Mbps the raw transfer floor is 44.4 hours. An account averaging the full 500 GB has enough pooled B2 allowance for the example restore if other traffic leaves that capacity. That brings the standalone price floor to $14.81 with the same labor. Billing Archive on the existing Family invoice saves a separate $0.30 charge. At 500 GB, the test price contributes $1.45 at a 15% store fee and loses $1.32 at 30%. A 25% contribution target requires about $20.40 on standalone web or $19.98 on the combined invoice in the stressed restore case. Round up to the next cent when setting a price from the exact threshold. These are price experiments, with distribution, support, restore obligations and willingness to pay still to verify. [Offer calculations](economics/offers.csv)

## Gift activation and fulfillment

The example is a $29.97 three-month prepaid web gift with 5% refunds, $1.17 processing, $1 of additional support per purchase and a $2.57 service provision per purchase. At 80% activation, $2.17 of the service provision represents modeled fulfillment and $0.41 stands behind unredeemed, unrefunded gifts. At 50% activation the split is $1.35 and $1.22, while at 95% activation all $2.57 represents modeled fulfillment. After reserving delivery for every unrefunded gift, modeled contribution is $23.73 per purchase in all three cases. Family price, prepaid term, activation, refunds, support and timing are editable. Cash receipt and when prepaid obligations count as recognized revenue need a separate accounting policy. [Gift flow](commercial-model.md#give-a-film-to-grandparents) · [Offer calculations](economics/offers.csv)
