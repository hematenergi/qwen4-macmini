# qwen4-macmini

The local harness lifted Qwen3.6 from **15/25 to 22/25** and Qwen4 UD-Q4_K_M from **20/25 to 24/25** on small synthetic tasks in OpenCode. Haiku 5.5 scored **25/25**. These scores come from one round on December 13, 2026, under the earlier protocol documented in the research notebook's `docs/TEMUAN.md`. The raw December 13 small-task results are not public. UD-Q4_K_M was later dropped from the quantization comparison for speed.

The goal is agent work you can trust without watching every step. We run Qwen3.6 and Qwen4 on a 24 GB Apple M4 Mac mini and publish synthetic tasks, graders, and run results. **Real repository tasks timed out in the December 13 trials under earlier settings and have not been retested.** The scores below measure work on bounded tasks with explicit checks.

[Coding results](results/coding/report.md) · [Generation speed](results/coding/throughput.md) · [Research baseline](results/research/report.md) · [Citation transfer pilot](results/research/transfer-report.md)

## What the experiments show

### Coding and agent tasks

| Qwen4 variant | Six synthetic coding tasks, three rounds | 25 small agent tasks, one round |
|---|---:|---:|
| UD-IQ2_M | 6/6 in every round | 24/25 |
| GSQ-RCO-IQ3_XXS | 6/6 in every round | 23/25 |

Both variants reached the medium set's scoring ceiling. The small set separated them by one task in a single round. UD-Q4_K_M was too slow for routine use on this Mac at about 13 tokens/s. It passed the three tasks it completed before the run ended. Haiku's medium coding run ended before scoring. See the [coding report](results/coding/report.md) and [incomplete UD-Q4_K_M results](results/coding/qwen4-q4-incomplete.jsonl).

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
| GPT-6.2 Sol (medium reasoning) | 9/9, 9/9 | 6/6, 6/6 |
| Qwen4 UD-IQ2_M with research skill | 9/9, 9/9 | 6/6, 4/6 |
| Qwen3.6 UD-Q2_K_XL with research skill | 8/9, 9/9 | 4/6, 4/6 |

Each column shows two rounds. The local research runs used thinking off. Qwen4 matched GPT-6.2 Sol in both supplied-evidence rounds. Only GPT-6.2 Sol received full credit in both web rounds. All local web claim values matched the answer key. The citation misses were on the claims about HTTP. Qwen3.6's 8/9 on the fictional packet came from one incorrect value.

The grader records values, primary citations, and observed source openings separately. An opening shows a tool event. Whether the relevant passage reached the model remains uncertain. The repeated web rounds used the same three topics. [Claim records and timings](results/research/report.md)

## Daily model choices

| Model | Tested use |
|---|---|
| Qwen3.6 UD-Q2_K_XL | Start with small tasks that have an independent grader. The earlier OpenCode harness run passed 22/25. |
| Qwen4 UD-IQ2_M | Use for bounded coding with a grader or comparison of supplied documents. The coding and research results above cover both uses. |

GSQ was removed after the coding comparison. UD-IQ2_M still uses the shared n-gram table.

## What ran on the Mac

Splash serves the model locally. Pi is the command-line agent runtime that manages the model conversation and tool calls. little-coder wraps Pi with extensions for local coding models. The `local-agent` launcher connects that stack to Splash and loads this repo's checks.

| Harness check | Failure it addresses |
|---|---|
| Check syntax after edits and return diagnostics. | An edit leaves Python, JavaScript, TypeScript, or JSON that fails to parse. |
| Look for requested output files and remind the agent when one is missing. | The final response claims a deliverable exists but the workspace lacks it. |
| Run registered project checks and prompt for a check after unchecked edits. | A syntactically valid change breaks tests, type checking, linting, or the build. |
| Keep dispatched agents inside the same workspace and prevent nested dispatch. | A delegated task leaves the intended scope or spawns further agents. |

The harness can retrieve focused source excerpts. Claim-by-claim citation checking is an instruction in the [research skill](harness/skills/verify-research/SKILL.md). The research grader scores citations after the run.

The [citation transfer pilot](results/research/transfer-report.md) moves to new topics and runs the same questions with and without supplied source excerpts. It scores acquisition, interpretation, and citation separately. The next experiment is to repeat the matched test on a new set with the research skill enabled and disabled to measure its contribution.

The quantization comparison used the default local thinking setting. The runner captured `reasoning_effort: medium` and a 16,384-token output limit across 629 requests, with no observed length stops. The repo, harness workspace, and both retained variants' main weights were on an **external USB SSD**. Their shared auxiliary table lived on internal storage. No storage A/B was run. [Setup, elapsed times, and protocol](results/coding/report.md)

### Actual Qwen4 file sizes

| Variant | Main GGUF on external SSD | Shared n-gram table on internal SSD | Total referenced |
|---|---:|---:|---:|
| UD-IQ2_M | 15.1 GB | 11.5 GB | 26.6 GB |
| GSQ-RCO-IQ3_XXS | 15.5 GB | 11.5 GB | 27.1 GB |

Splash's 16 GB entry for GSQ matched the rounded size of its first file. At measurement time both variants referenced the same physical n-gram table. While both variants were installed, GSQ added about 15.5 GB on the external SSD. Runtime RAM for this pair was not measured head-to-head. [Exact file sizes and scope](results/coding/report.md#installed-file-sizes)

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

For a new research run, select the matching local model in Splash. The optional GPT-6.2 Sol baseline uses the Codex CLI with synthetic inputs. Check that the server is idle before switching models.

```bash
python3 -B bench/research/run.py qwen4 --set holdout --skill --thinking off --rounds 2
python3 -B bench/research/run.py qwen4 --set web --skill --thinking off --rounds 2
```

The coding and research baseline results used the original task contracts and harness tools. Repeating the commands above with the English release generates new measurements. To reproduce the English citation pilot, select the corresponding local model in Splash before each command.

```bash
python3 -B bench/research/run.py qwen36 --set transfer --skill --thinking off --rounds 1
python3 -B bench/research/run.py qwen4 --set transfer --skill --thinking off --rounds 1
```

Use `runs/` for local reruns and `results/` for published measurements.

This project uses [Fragment](https://hematenergi.github.io/fragment/) to keep research handoffs verifiable.

## License

[MIT](LICENSE) covers this project's code and documentation. Model weights and external dependencies retain their own licenses.
