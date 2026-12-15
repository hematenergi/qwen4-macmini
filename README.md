# qwen4-macmini

The repo harness helped Qwen3.6 on our 24 GB M4 Mac mini. It went from 49 to 57 passes out of 75. Qwen4 UD-IQ2_M went from 68 to 67, and its score with the repo harness off still beat Qwen3.6 with it on.

<p align="center">
  <img src="docs/assets/mac-mini-results.svg" width="620" alt="On a 24 GB M4 Mac mini, 25 synthetic tasks ran three times per setup. Qwen3.6 passed 49 of 75 with the repo harness off and 57 with it on. Qwen4 IQ2_M passed 68 with it off and 67 with it on. Both setups kept little-coder and Pi defaults. IQ2_M shared Splash with another client in round one.">
</p>

The hype around Qwen4's release made us wonder if a local agent could finish a job while we did something else. We ran the same 25 synthetic tasks three times per setup, keeping the little-coder and Pi defaults in both. Timeouts counted as failures. IQ2_M shared Splash with another client in round one and tied across both setups in the later rounds. [Paired harness results](results/coding/harness-ab.md)

Real repository tasks timed out under the December 13 settings and have yet to be retested. Token generation speeds come from separate trials. [Generation speed report](results/coding/throughput.md)

## Which model to run

With the repo harness on, Qwen3.6 was quicker on small synthetic tasks and IQ2_M passed more. Qwen3.6 passed 57 of 75, with a median task time of about 20–31 seconds across rounds. IQ2_M passed 67 of 75 at about 63–91 seconds. The high end for IQ2_M came from the round with the competing client. [Paired harness results](results/coding/harness-ab.md)

IQ2_M and GSQ both passed every medium task in all three rounds. On the small tasks, IQ2_M passed 24 out of 25 and GSQ passed 23. That single round leaves the accuracy ranking open. GSQ was faster on medium tasks, and IQ2_M was faster on small tasks. [Coding scores and setup](results/coding/report.md)

<p align="center">
  <img src="docs/assets/qwen4-task-times.svg" width="620" alt="Median task time including tools. On medium tasks, IQ2_M took 129.1 seconds and GSQ took 113.7. On small tasks, IQ2_M took 56.0 seconds and GSQ took 65.7.">
</p>

GSQ was removed after the comparison. IQ2_M still uses the shared n-gram table.

## What happens after an edit?

The system prompt sets the working rules for the agent. The launcher adds [the harness rules](harness/AGENTS.md) and any project `AGENTS.md` or `CLAUDE.md`. Those rules ask the agent to track requested files, test changes, and report what it checked.

The harness checks syntax after edits and reminds the agent if a requested file is missing. The agent can also call `check_project` to run registered tests, linters, or type checks.

```mermaid
flowchart LR
    P[System prompt] --> A[Agent]
    A --> H[Harness checks]
    H -->|Diagnostics or reminder| A
```

Splash runs the model locally. little-coder adds coding tools to Pi, the agent that manages the conversation and tool calls. [Setup and checks](docs/INSTALL.md)

The module guide lists what each check catches and how it is tested. The paired benchmark predates these fixes. [Harness module guide](harness/README.md)

## A bugfix with a checked finish

The harness only reminds the agent to test. A separate opt-in runner issues the verdict instead. It reproduces the bug before the edit, reruns the same check on the final source, and drops the proof if the code changes afterward. [Runner results](results/coding/verified-bugfix.md)

On three small synthetic fixtures with a 65-second attempt cap, Qwen3.6 verified 9 of 9 and IQ2_M verified 6 of 9. All three IQ2_M misses were timeouts. With a 180-second cap both verified 9 of 9, at 29.0 seconds per verified task for Qwen3.6 and 53.3 for IQ2_M. The first result measured speed, not ability. [Longer cap](results/coding/verified-bugfix-extended.md)

On three harder two-file fixtures at 180 seconds, Qwen3.6 verified 0 of 9 and IQ2_M verified 1 of 9. Every miss was a timeout, so the budget decided the result and neither model came out ahead. A 600-second rerun has not run. Splash took 26 seconds to switch from Qwen3.6 to IQ2_M, from one observation. [Harder fixtures](results/coding/verified-bugfix-hard.md)

A replay prototype checks that a test fails again when the fix is removed, runs the changed lines, and matches the reported symptom. It lives in the benchmark runner and has no effect on the interactive agent. [Replay prototype](results/coding/reproduction-replay.md)

## Where the citations went wrong

IQ2_M matched GPT-6.2 Sol twice when both got the evidence up front. On the open web, the local models got the HTTP answers right and sometimes cited the wrong page. The logs leave it unclear which passages reached the model. [Research baseline](results/research/report.md)

On new topics, IQ2_M cited all three official pages when given their URLs and finished sooner with excerpts. Finding the pages without those URLs is still an open question. [Citation transfer pilot](results/research/transfer-report.md)

Use `/skill:test-hypotheses` to pick one check that can tell two explanations apart. Use `/skill:deep-research` to compare sources and say where the evidence runs out. [Hypothesis skill](harness/skills/test-hypotheses/SKILL.md) · [Deep research skill](harness/skills/deep-research/SKILL.md)

When web requests keep failing, the launcher ends the search for that turn and keeps the evidence it found. [Web recovery](results/research/web-recovery-smoke.md)

## Three landing pages for a fictional product

On December 14, we tried three Indonesian landing pages for KantongKu, a fictional cash book for food stalls. A separate agent wrote the briefs and deployed the pages. The third run changed both the model and the brief, so the model comparison is inconclusive. Nobody reviewed the pages blind. Open any screenshot for full size.

| Qwen3.6 · plain brief | Qwen3.6 · standard skill | Qwen4 · flagship brief |
| :---: | :---: | :---: |
| <a href="docs/assets/kantongku-plain.jpg"><img src="docs/assets/kantongku-plain.jpg" width="200" alt="Fictional KantongKu landing page with a centered headline and green sign-up button."></a> | <a href="docs/assets/kantongku-skill.jpg"><img src="docs/assets/kantongku-skill.jpg" width="200" alt="Fictional KantongKu landing page with a sample daily profit card below the sign-up button."></a> | <a href="docs/assets/kantongku-flagship.jpg"><img src="docs/assets/kantongku-flagship.jpg" width="200" alt="Fictional KantongKu landing page with a cash book showing three attempts to reconcile sales."></a> |
| Centered headline | Daily profit card | Cash-book recounts |

## Try it on your Mac

Follow the [macOS setup guide](docs/INSTALL.md). To check the fixtures and graders first, run the validation commands before loading a model.

[MIT license](LICENSE)

## Made by

- [Utopy](https://utopy.net) is a one-person company.
- [Gandeng](https://gandeng.biz.id) manages websites for businesses in Indonesia.
