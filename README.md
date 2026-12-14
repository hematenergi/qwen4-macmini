# qwen4-macmini

Qwen4 and Qwen3.6 as working agents on a 24 GB Apple M4 Mac mini. This repository records the tasks, graders, harness, and per-run results. We test how far Qwen3.6 and Qwen4 can go on everyday tasks when paired with explicit instructions, reliable tools, and checks that other people can repeat. The practical goal is to spend less time supervising routine work and more time on decisions that need judgment.

[Coding results](results/coding/report.md) · [Generation speed](results/coding/throughput.md) · [Research results](results/research/report.md)

## What the experiments show

### Coding and agent tasks

| Qwen4 variant | Six synthetic coding tasks, three rounds | 25 small agent tasks, one round |
|---|---:|---:|
| UD-IQ2_M | 6/6 in every round | 24/25 |
| GSQ-RCO-IQ3_XXS | 6/6 in every round | 23/25 |

The medium set hit its scoring ceiling. One task separates the small results from a single round, so the experiment establishes no quality winner. The owner withdrew UD-Q4_K_M after observing about 13 tokens/s in daily-work conditions on this Mac. Its three completed tasks passed and remain available as [incomplete results](results/coding/qwen4-q4-incomplete.jsonl). Haiku's OAuth expired before scoring, leaving the medium cloud baseline open. The [coding report](results/coding/report.md) links to the graded runs.

### Generation speed on the 24 GB M4

| Model | Generation throughput | Test |
|---|---:|---|
| Qwen3.6 UD-Q2_K_XL | 93.2 code, 78.3 prose, 84.3 long-prompt tok/s | Earlier workload medians, external SSD |
| Qwen4 UD-IQ2_M | **42.3 tok/s** | Six-request mean, external SSD main file |
| Qwen4 UD-Q4_K_M | **28.8 tok/s** | Six-request mean, internal SSD main file |
| Qwen4 GSQ-RCO-IQ3_XXS | Unmeasured | The agent benchmark recorded task wall time |

Q4_K_M also ran at about 13 tok/s in the owner's daily-use observation. The six-request Qwen4 trial used Splash 1.8.1 in High Performance mode. Its long prompts took about 35–36 seconds to reach the first token. [Per-run rates, first-token latency, and setup](results/coding/throughput.md)

### Research and source verification

| Setup | Fictional evidence packet | Public-source exercise |
|---|---:|---:|
| Sol medium | 9/9, 9/9 | 6/6, 6/6 |
| Qwen4 UD-IQ2_M with research skill | 9/9, 9/9 | 6/6, 4/6 |
| Qwen3.6 UD-Q2_K_XL with research skill | 8/9, 9/9 | 4/6, 4/6 |

Each column shows two rounds. The local research runs used thinking off. Qwen4 matched Sol on both rounds of the fictional packet with evidence already supplied. Neither local model consistently matched Sol on web research. All local web claim values were correct. Missed web points came from HTTP citations, while Qwen3.6's 8/9 reflected a wrong value in a packet that supplied the relevant records.

The grader records values, primary citations, and observed source openings separately. An opening shows a tool event. Whether the relevant passage reached the model remains uncertain. The repeated web rounds used the same three topics. [Claim records and timings](results/research/report.md)

## Daily model choices

Use Qwen3.6 for routine local work and keep **Qwen4 UD-IQ2_M** as the usual step up. This is a workflow recommendation based on the tested tasks.

| Model | When to use it |
|---|---|
| Qwen3.6 UD-Q2_K_XL | Inspect a repo, read logs, summarize diffs, and make small edits with a clear local check. |
| Qwen4 UD-IQ2_M | Compare supplied documents or tackle a bounded coding task with a grader. This is the Qwen4 variant used in the research comparison. |
| Qwen4 GSQ-RCO-IQ3_XXS | Consider it for batches of checkable coding tasks. Its median medium-task time was 114 seconds versus 129 for IQ2_M, with the same scores. Its median small-task time was 66 seconds versus 56 for IQ2_M. |
| Sonnet | Review designs and patches, challenge assumptions, and weigh cross-module implementation trade-offs. |
| Sol | Verify consequential claims against primary sources and use voice to work through architecture decisions. |

Use one local model at a time. After two failures on the same check, hand off the evidence, the latest result, and the outstanding question. Sonnet's review role and Sol's voice role reflect workflow preference. The study compared Sol medium on research tasks and did not evaluate Sonnet or voice.

## What ran on the Mac

`local-agent` connects Splash to little-coder and Pi. The harness returns syntax diagnostics after edits, runs an explicit set of project checks, supports focused web excerpts, and constrains subagent dispatch. The installed revision was smoke-tested through the live launcher. The subsequent English prompt translation was checked in the repo after the model runs.

The quantization comparison used the default local thinking setting. The runner captured `reasoning_effort: medium` and a 16,384-token output limit across 629 requests, with no observed length stops. The repo, harness workspace, and both retained variants' main weights were on an **external USB SSD**. Their shared auxiliary table lived on internal storage. No storage A/B was run. [Setup, elapsed times, and protocol](results/coding/report.md)

### Actual Qwen4 file sizes

| Variant | Main GGUF on external SSD | Shared n-gram table on internal SSD | Total referenced |
|---|---:|---:|---:|
| UD-IQ2_M | 15.1 GB | 11.5 GB | 26.6 GB |
| GSQ-RCO-IQ3_XXS | 15.5 GB | 11.5 GB | 27.1 GB |

Splash's 16 GB entry for GSQ matches the rounded size of its first file. At measurement time both variants referenced the same physical n-gram table. Keeping GSQ alongside IQ2_M added about 15.5 GB on the external SSD. Runtime RAM for this pair was not measured head-to-head. [Exact file sizes and scope](results/coding/report.md#installed-file-sizes)

Both builds compress the same Qwen4-35B-A3B model. Unsloth uses its Dynamic quantization recipe, while ISTA-DASLab uses GSQ to quantize weights and RCO to choose precision per tensor within a size budget. Two builds can occupy nearly the same disk space while assigning that space differently. That can change accuracy and speed by task and runtime. [Unsloth model card](https://huggingface.co/unsloth/Qwen4-35B-A3B-GGUF) · [ISTA-DASLab model card](https://huggingface.co/ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF#quantization-procedure)

## Reproduce and inspect

Follow the [macOS setup guide](docs/INSTALL.md). The validation commands exercise fixtures and graders without requesting a model.

```bash
node --test bench/harness/test.mjs
python3 -B bench/agent/compare-quants.py validate
python3 -B bench/research/test_grader.py
zsh -n bin/local-agent
```

For a new coding run, select UD-IQ2_M in Splash and run the two suites. Each task receives a clean workspace.

```bash
python3 -B bench/agent/compare-quants.py iq2 --suite medium --rounds 3
python3 -B bench/agent/compare-quants.py iq2 --suite small --rounds 1
```

For a new research run, select the matching local model in Splash. The optional Sol baseline uses the Codex CLI with synthetic inputs. Check that the server is idle before switching models.

```bash
python3 -B bench/research/run.py qwen4 --set holdout --skill --thinking off --rounds 2
python3 -B bench/research/run.py qwen4 --set web --skill --thinking off --rounds 2
```

The published results are from the December 14 experiments. The public runner uses translated task contracts and renamed harness tools. Repeating the commands above generates a new measurement. Use `runs/` to inspect local reruns and `results/` for the historical evidence.

This project uses [Fragment](https://hematenergi.github.io/fragment/) to keep research handoffs verifiable.

## License

[MIT](LICENSE) covers this project's code and documentation. Model weights and external dependencies retain their own licenses.
