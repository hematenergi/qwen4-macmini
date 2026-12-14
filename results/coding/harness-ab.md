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

OpenCode's December 13 measurements use a separate protocol. This test measures the difference made by the rules and tools that ship in this repository.
