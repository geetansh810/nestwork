---
name: run-and-triage
description: "Run tests, separate flaky from real failures, report the cause."
---

# Run and triage

1. Run the repo's test command. Record pass, fail and skipped counts.
2. For each failure: read the message, find the line, and classify: real bug, bad test, flaky, environment.
3. Re-run a failing test alone, then several times. Fails every time: real or bad test. Fails sometimes: flaky.
4. Report: test name, classification, evidence, and the smallest fix. Real bugs get a short reproduction.
5. Do not fix product code. Do not delete or skip a failing test to make the run pass.
