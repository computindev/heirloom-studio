# Diagnosing a browser failure before the runner stops

A maintainer needs the name and position of a failed acceptance case, even when an unrelated step consumes the job's remaining time. The Linux job keeps its 25-minute ceiling, the full production build, both browser suites as configured by the repository, integration tests and the comparison with the independent Mac launcher gate.

## Reproducible observation

In [job 164438064314](https://github.com/computindev/heirloom-studio/pull/55/checks) the Ubuntu installation and media checks took 452 seconds. Apt spent 410 seconds fetching 94.1 MB including a recommended speech package. Integration took 471 seconds. The browser run began 985 seconds into the job. The terse CI output showed failures without their test names when the runner interrupted the job. Compare [the previous main build](https://github.com/computindev/heirloom-studio/actions/runs/53102275593) at 40 seconds for the installation and media checks, and [a later main build](https://github.com/computindev/heirloom-studio/actions/runs/53112661847) at 21 seconds. Those jobs vary in CPU and package service time. None of these measurements demonstrates a speedup.

Use only the required Ubuntu dependencies of FFmpeg. Keep the installed Chrome, codec and media capability checks. Send the browser result to both Playwright's list and GitHub reporters. This leaves an annotation as each failure is reported. It cannot diagnose an interruption inside the very first unfinished assertion. No result cache or credentials are added.

A local disposable Playwright spec failed one assertion deliberately, then printed a marker from the next test. With `CI=1` and `--reporter=list,github`, the error annotation contained the test name, source, line and column before the marker. The remaining test ran and the command exited with status 1.

## Parallel reproductions

`tests/local.spec.ts` previously required the Google Photos redirect to use port 3157 even when Studio ran on a separate test port. A run on 3760 failed before the simulated rejection. The expected URL now follows the active page origin and still checks the exact callback path. Rerun the Google Photos rejection case with the test config's port changed in a temporary copy, one worker and separate fixture and TV ports. The rejection and cancellation work with no real Google credentials or live consent.

Consider a separate job only after measuring new runs against these observations. Splitting jobs repeats tool setup, and some browser cases share setup paths. Neither retries nor skipped cases belong in this change.
