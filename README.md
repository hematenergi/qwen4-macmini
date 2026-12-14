# qwen4-macmini

How much work can you leave to a Mac mini without watching it?

![On a 24 GB M4 Mac mini, the OpenCode harness raised Qwen3.6 from 15 to 22 and Qwen4 UD-Q4_K_M from 20 to 24 out of 25 small synthetic tasks. Haiku 5.5 scored 25. Qwen3.6 generated 93.2 tokens per second on short code in a separate trial. Qwen4 averaged 42.3 for IQ2_M and 28.8 for Q4_K_M in its decoding trial. Earlier real-repository tasks timed out and have not been retested. Web citations varied.](docs/assets/mac-mini-results.svg)

- Both local models passed more small tasks after OpenCode got instructions and a guard plugin.
- IQ2_M generated tokens faster than Q4_K_M. The trial used an external SSD for IQ2_M and internal storage for Q4_K_M. [Generation speed report](results/coding/throughput.md)
- Real repository tasks timed out under the December 13 settings. Those tasks have yet to be retested.

The OpenCode scores come from one round on December 13, 2026, documented in the research notebook's `docs/TEMUAN.md`. The raw files for that round are private. The Qwen4 score used UD-Q4_K_M, which was later dropped from the agent comparison for speed.

## Which model to run

Use Qwen3.6 for small jobs you can grade. Try IQ2_M for coding tasks with tests or for comparing documents you can supply.

IQ2_M and GSQ both passed every medium task in all three rounds. On the small tasks, IQ2_M passed 24 out of 25 and GSQ passed 23. That single round leaves the accuracy ranking open. GSQ was faster on medium tasks, and IQ2_M was faster on small tasks. [Coding scores and setup](results/coding/report.md)

![Median task time including tools. On medium tasks, IQ2_M took 129.1 seconds and GSQ took 113.7. On small tasks, IQ2_M took 56.0 seconds and GSQ took 65.7.](docs/assets/qwen4-task-times.svg)

GSQ was removed after the comparison. IQ2_M still uses the shared n-gram table.

## What happens after an edit?

Splash runs the model on the Mac. Pi manages the conversation and tool calls. little-coder adds coding tools to Pi. The launcher checks edited files for syntax errors and asks for any missing files you requested.

```mermaid
flowchart LR
    A[Agent edits or drafts a reply] --> B[Harness checks syntax and files]
    B -->|Error or missing file| A
```

Syntax checks catch a broken edit. Project tests and type checks can catch failures that parse cleanly. [Setup and checks](docs/INSTALL.md)

## Where the citations went wrong

IQ2_M matched GPT-6.2 Sol twice when both got the evidence up front. On the open web, the local models got the claim values right and sometimes cited the wrong page for claims about HTTP. Citation checking is an instruction in the research prompt. The grader scores sources after the run. [Research baseline](results/research/report.md)

IQ2_M cited all three official pages on new topics when the prompt supplied their URLs. It finished sooner when the prompt also supplied excerpts. The trial leaves open how often IQ2_M can find the right source on its own. [Citation transfer pilot](results/research/transfer-report.md)

## Try it on your Mac

Follow the [macOS setup guide](docs/INSTALL.md). To check the fixtures and graders first, run the validation commands before loading a model.

[MIT license](LICENSE)
