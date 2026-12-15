# qwen4-macmini

People were excited about Qwen4's release. We wanted to see if it could finish a job on our Mac mini while we did something else.

<p align="center">
  <img src="docs/assets/mac-mini-results.svg" width="620" alt="On a 24 GB M4 Mac mini, Qwen3.6 UD-Q2_K_XL scored 49 out of 75 bare and 57 out of 75 with the harness. Qwen4 UD-IQ2_M scored 68 out of 75 bare and 67 out of 75 with the harness. Separate trials measured 93.2 tokens per second for Qwen3.6 on short code, 42.3 for IQ2_M, and 28.8 for Q4_K_M. Earlier repository tasks timed out. Web citations varied.">
</p>

- The harness helped Qwen3.6 here. It went from 49 to 57 passes out of 75. IQ2_M went from 68 to 67 and tied in the last two rounds. [Paired harness results](results/coding/harness-ab.md)
- IQ2_M generated tokens faster than Q4_K_M. The trial used an external SSD for IQ2_M and internal storage for Q4_K_M. [Generation speed report](results/coding/throughput.md)
- Real repository tasks timed out under the December 13 settings. Those tasks have yet to be retested.

Each model ran the same 25 synthetic tasks three times per condition. Timeouts count as failures. The report also records the earlier OpenCode results.

## Which model to run

Use Qwen3.6 for small jobs you can grade. Try IQ2_M for coding tasks with tests or for comparing documents you can supply.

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

## Where the citations went wrong

IQ2_M matched GPT-6.2 Sol twice when both got the evidence up front. On the open web, the local models got the claim values right and sometimes cited the wrong page for claims about HTTP. Citation checking is an instruction in the research prompt. The grader scores sources after the run. [Research baseline](results/research/report.md)

IQ2_M cited all three official pages on new topics when the prompt supplied their URLs. It finished sooner when the prompt also supplied excerpts. The trial leaves open how often IQ2_M can find the right source on its own. [Citation transfer pilot](results/research/transfer-report.md)

When an answer cites the wrong page, did the relevant passage reach the model? The hypothesis skill asks for one check that can answer that question. [Hypothesis skill](harness/skills/test-hypotheses/SKILL.md) · [Qwen3.6 smoke test](results/research/hypothesis-smoke.md)

Use `/skill:deep-research` for questions that need several sources. It checks corrections and independent records, then cites what each source can establish. [Deep research skill](harness/skills/deep-research/SKILL.md) · [Qwen3.6 smoke test](results/research/deep-research-smoke.md)

When web failures pile up, the launcher closes web acquisition for the turn and keeps references to the tool results already saved in the session. [Web recovery smoke test](results/research/web-recovery-smoke.md)

## Three landing pages for a fictional product

On December 14, we tried three briefs for KantongKu, a fictional cash book for small food stalls. The models wrote the pages in Indonesian. A separate agent wrote the briefs and deployed the pages.

| Qwen3.6 with a plain brief | Qwen3.6 with a brief and a standard skill | Qwen4 with a flagship brief |
| :---: | :---: | :---: |
| <img src="docs/assets/kantongku-plain.jpg" width="200" alt="Fictional KantongKu landing page with a centered headline and green sign-up button."> | <img src="docs/assets/kantongku-skill.jpg" width="200" alt="Fictional KantongKu landing page with a sample daily profit card."> | <img src="docs/assets/kantongku-flagship.jpg" width="200" alt="Fictional KantongKu landing page with a cash book showing three attempts to reconcile sales."> |
| 7,316 bytes of HTML | 11,237 bytes of HTML | 17,080 bytes of HTML |

The third run changed both the model and the brief, so the trial does not show which model is better. Nobody reviewed the pages blind.

## Try it on your Mac

Follow the [macOS setup guide](docs/INSTALL.md). To check the fixtures and graders first, run the validation commands before loading a model.

[MIT license](LICENSE)

## Made by

- [Utopy](https://utopy.net) is a one-person company.
- [Gandeng](https://gandeng.biz.id) manages websites for businesses in Indonesia.
