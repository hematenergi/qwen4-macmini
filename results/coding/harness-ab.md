# The published harness on 25 small tasks

Protocol recorded before live scoring on December 14, 2026. The test uses the English tasks and graders in this repository. It compares the published harness with a control on Qwen3.6 UD-Q2_K_XL and Qwen4 UD-IQ2_M.

| Condition | Agent setup |
|---|---|
| Bare | Run `bin/local-agent` with the repository's rules, skills, and extra tool extensions disabled. The little-coder and Pi defaults still apply. |
| Harness | Run the same launcher with the repository's rules, skills, and extra tool extensions enabled. Use the checked-in harness settings. |

Both conditions use the same Splash instance, model variant, little-coder and Pi installation, macOS sandbox, task prompt, and initial files. They use medium thinking, the launcher's model profile, and a fresh workspace and agent state for every task. Automatic discovery of external rules and skills is disabled in both conditions. The default web tools are disabled in both. A shared probe records request settings and length stops. The `version` task can exercise web tools supplied by the harness. Its grader checks the version written to disk.

Each task has a 180-second wall-clock limit in both conditions. A task timeout or grader timeout counts as a failure. A launcher or model error interrupts the run and leaves that task pending. Results contain the task ID, condition, order, outcome, elapsed time, request settings, and length stops. They omit transcripts, machine paths, and personal names.

Each round pairs the two conditions on the same 25 tasks. The condition order alternates across tasks and reverses the next round. One local model runs at a time. Finish and report round one on both models before continuing to rounds two and three.

```bash
python3 -B bench/agent/compare-quants.py iq2 --harness-round 1
python3 -B bench/agent/compare-quants.py qwen36 --harness-round 1
```

## Run notes

The test machine used macOS 27.2.1, Splash 1.8.1, Node.js 22.22.2, little-coder 1.20.0, and Pi 0.83.0. Splash was set to one concurrent request.

A second local client used the same Splash server during the first Qwen4 round. The runner waited for idle before each trial, but the other client could submit a request after a trial started. The benchmark resumed from the saved task after a busy-server interruption. Shared contention limits interpretation of wall-clock times and timeout differences. We paused the benchmark until the competing session finished. Five Qwen4 timeout records already existed at the pause and remain in the results.

## Results

| Model | Round | Bare | Harness | Difference | Timeouts, bare / harness | Median seconds, bare / harness |
|---|---:|---:|---:|---:|---:|---:|
| [Qwen3.6 UD-Q2_K_XL](harness-ab-qwen36.jsonl) | 1 | 17/25 | 20/25 | +3 | 0 / 0 | 20.7 / 29.9 |
| [Qwen3.6 UD-Q2_K_XL](harness-ab-qwen36.jsonl) | 2 | 16/25 | 17/25 | +1 | 0 / 1 | 25.6 / 20.2 |
| [Qwen3.6 UD-Q2_K_XL](harness-ab-qwen36.jsonl) | 3 | 16/25 | 20/25 | +4 | 0 / 0 | 20.9 / 31.2 |
| [Qwen4 UD-IQ2_M](harness-ab-iq2.jsonl) | 1 | 21/25 | 20/25 | -1 | 3 / 4 | 55.3 / 90.6 |
| [Qwen4 UD-IQ2_M](harness-ab-iq2.jsonl) | 2 | 23/25 | 23/25 | 0 | 2 / 2 | 50.5 / 66.8 |
| [Qwen4 UD-IQ2_M](harness-ab-iq2.jsonl) | 3 | 24/25 | 24/25 | 0 | 1 / 1 | 65.3 / 63.3 |

Qwen3.6 UD-Q2_K_XL scored 49 out of 75 bare and 57 out of 75 with the harness. 12 paired attempts changed from fail to pass and 4 changed from pass to fail.

Qwen4 UD-IQ2_M scored 68 out of 75 bare and 67 out of 75 with the harness. Five paired attempts changed from fail to pass and six changed from pass to fail. The conditions tied in the two rounds after the competing session ended.

Scores pool repeated attempts on the same 25 synthetic tasks. Median time covers agent execution and includes timed-out attempts.

## Earlier OpenCode evidence

The December 13 trial used a different runtime and harness. One round of the 25 small synthetic tasks scored 15 with stock OpenCode and 22 with its harness for Qwen3.6. Qwen4 UD-Q4_K_M scored 20 and 24, respectively. Haiku 5.5 scored 25. The original benchmark notes and raw data remain private. These scores describe the OpenCode setup and provide historical context for the published-harness test.
