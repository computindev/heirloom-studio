# Verify both parts of a film change

**H85 · 1 January 2027.** A 25-minute Linux job had to finish integration tests before anyone could see the first browser result. On a slow machine this lost the browser verdict even when the application was working. Preserve the entire review contract. Keep the macOS package, both Ubuntu suites, an explicit Linux verdict and the latest Codex review on the matching revision.

## What we measured

Sampled every completed run from [PR 61](https://github.com/computindev/heirloom-studio/actions/runs/53119041159) at 09:25 UTC through [the first PR 65 candidate](https://github.com/computindev/heirloom-studio/actions/runs/53131032646) ending at 11:38. A Linux attempt starts at workflow creation, or at the replacement job's creation for a rerun. Finish is the last applicable job completion. Queue includes provisioning. Summed job time excludes a macOS result carried over into a rerun with identical start time. Tests run on GitHub's event checkout, including the synthetic merge for a pull request. The table identifies the event head and links the individual jobs. A result for that head is never reused for a later PR.

| Head | Event and attempt | Wait, s | Total job time, s | Setup, s | Integration, s | Browser, s | Verdict |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `4021570` | [PR · 1](https://github.com/computindev/heirloom-studio/actions/runs/53119041159/attempts/1) | 1131 | 1243 | 29 | 478 | 556 | Pass |
| `b6019c1` | [main · 1](https://github.com/computindev/heirloom-studio/actions/runs/53121043112/attempts/1) | 1115 | 1240 | 28 | 472 | 551 | Pass |
| `a023d7f` | [PR · 1](https://github.com/computindev/heirloom-studio/actions/runs/53121138493/attempts/1) | 1519 | 1637 | 785 | 492 | 174 | Cancelled at limit |
| `a023d7f` | [PR · 2](https://github.com/computindev/heirloom-studio/actions/runs/53121138493/attempts/2) | 866 | 863 | 42 | 348 | 425 | Pass |
| `2593f07` | [main · 1](https://github.com/computindev/heirloom-studio/actions/runs/53125432326/attempts/1) | 945 | 1097 | 34 | 380 | 479 | Pass |
| `a40beaf` | [PR · 1](https://github.com/computindev/heirloom-studio/actions/runs/53125532369/attempts/1) | 838 | 982 | 24 | 330 | 433 | Pass |
| `a50be01` | [main · 1](https://github.com/computindev/heirloom-studio/actions/runs/53127105192/attempts/1) | 1099 | 1217 | 26 | 474 | 536 | Fail |
| `a50be01` | [main · 2](https://github.com/computindev/heirloom-studio/actions/runs/53127105192/attempts/2) | 1051 | 1048 | 30 | 432 | 527 | Pass |
| `0f7f260` | [PR · 1](https://github.com/computindev/heirloom-studio/actions/runs/53127191130/attempts/1) | 804 | 946 | 25 | 307 | 426 | Fail |
| `1d20077` | [PR · 1](https://github.com/computindev/heirloom-studio/actions/runs/53128800055/attempts/1) | 94 | 155 | 23 | 0 | 0 | Fail |
| `d304dc2` | [PR · 1](https://github.com/computindev/heirloom-studio/actions/runs/53129198408/attempts/1) | 802 | 937 | 23 | 305 | 432 | Pass |
| `29f4e1e` | [main · 1](https://github.com/computindev/heirloom-studio/actions/runs/53130982847/attempts/1) | 840 | 963 | 24 | 319 | 449 | Fail |
| `29f4e1e` | [main · 2](https://github.com/computindev/heirloom-studio/actions/runs/53130982847/attempts/2) | 973 | 971 | 27 | 405 | 489 | Fail |
| `3682de1` | [PR · 1](https://github.com/computindev/heirloom-studio/actions/runs/53131032646/attempts/1) | 1172 | 1273 | 32 | 473 | 602 | Fail |

Setup combines dependency installation and the media check. Zero means no measured seconds, including steps which could not start. The five green first attempts took 802–1,131 seconds, median 945. Job time on those five was 937–1,243 seconds, median 1,097. Median integration took 380 seconds and the browser 479. The median delay to the first runner was three seconds. All 14 attempts across 11 distinct event revisions included three Linux reruns and 25 runner starts, consuming 13,183 Linux and 1,389 Mac seconds. Seven distinct revisions passed in that window. That is 2,082 combined runner seconds per passing revision including all failed attempts, with a particularly slow [785-second install](https://github.com/computindev/heirloom-studio/actions/runs/53121138493/attempts/1) and several test fixes. The small sample includes changes to coverage. It cannot estimate a monthly bill, percentiles, cache state or failure frequency. There is no new cache, hosted tier, runner class or billing change.

## One reversible change

Use separate Linux runners for the two expensive suites. Each starts from the same checkout, Node 24, locked packages and checked codecs. `contracts` owns the economics suite, types, units and integrations. `browser` owns the original Playwright command with both reporters and the build. Playwright creates a separate library and launches its own server and worker. Each job keeps a 25-minute ceiling. `verify` examines both job results, even if a dependency fails. Require the independent `mac-launcher` just as before. Preserve pull requests and pushes to main, ref cancellation, read-only permissions, native media checks, tests and artifact settings. No path selection, cached verdict or retry.

Each complete attempt now starts four jobs in place of two. Dependency installation and Apt run twice, adding work and possible transient errors. Target an improvement of at least 20% in median time to a green verdict. For five comparable green first attempts, investigate or revert if median summed time exceeds the old median by over 15% or if the expected improvement is absent. Stop on a lost check or a false success. Reverting the workflow file to its pre-split revision restores the single job without changing any tests.

## Check the decision

- `actionlint` 1.7.12 accepted the workflow. Expanded the YAML, compared the shared setup and concatenated commands with the previous workflow, and compared the Mac job and event policy directly. Nine mutations, including lost tests, changed permissions on checkout and disabled work, failed the comparison.
- Ran the verdict script with all 36 combinations of success, failure, cancellation, skipped, empty and unknown values. Only two successful results together passed. Replayed the six original economic, type, unit, integration, browser and build step results grouped by suite across the 14 attempts. All 14 decisions matched the original Linux verdict. This replay validates the decision logic. The hosted runs must establish performance.
- To repeat, fetch `GET /repos/computindev/heirloom-studio/actions/runs/{id}/jobs?filter=all`, group by attempt, drop carried-forward start times and compare the intervals above. Check the current SHA, execution of every check and the two child results before merging. A cancelled workflow cannot count as success.
