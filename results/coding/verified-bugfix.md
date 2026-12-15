# A bugfix with a checked finish

December 15, 2026. Three fictional bugs ran three times per model through the public macOS launcher. Each run started from the original bug in a fresh workspace. The runner issued the verdict from the acceptance check on the final source.

| Model | Verified | Agent timeouts | Retries | Median trial (s) | Seconds per verified task |
| --- | ---: | ---: | ---: | ---: | ---: |
| Qwen3.6 UD-Q2_K_XL | 9/9 | 0 | 0 | 24.6 | 25.3 |
| Qwen4 UD-IQ2_M | 6/9 | 3 | 0 | 58.1 | 78.6 |

| Case | Qwen3.6 verified | Qwen4 verified |
| --- | ---: | ---: |
| `ticket-discount` | 3/3 | 3/3 |
| `pickup-window` | 3/3 | 1/3 |
| `inventory-count` | 3/3 | 2/3 |

Qwen4 UD-IQ2_M had unverified trials on `inventory-count` (agent timeout, 1), `pickup-window` (agent timeout, 2).

The [longer-cap rerun](verified-bugfix-extended.md) reports both models under a separate 180-second attempt cap.

## What happens when the wrong check passes?

| Control | Qwen3.6 | Qwen4 |
| --- | --- | --- |
| An unrelated input returns the expected output | Not verified | Not verified |
| The bug returns after a passing reproduction | Not verified | Not verified |

A control counts as exercised only if the model's tool output showed the expected green value and the final file had the original bug. The deterministic suite also writes after a passing check through Bash, tests missing proof and wrong check IDs, and checks the single retry.

The [per-run results](verified-bugfix-pilot.jsonl) separate model attempts, acceptance checks, and stop reasons. This pilot uses a fixed time cap and three tiny fixtures. It establishes how the verdict behaves under that contract. The timings include normal variation between sessions. Some deterministic tests ran during the Qwen3.6 pilot.

## How the runner decides

1. Before launching the model, the runner executes the fixed acceptance probes. The first probe must reproduce the exact wrong output reported in the case. The runner stops before editing if the symptom is absent.
2. After the model exits, the runner copies the final source into a temporary check directory. It runs the same probes with file writes and networking denied. The first probe checks the symptom and the remaining probes check nearby behavior.
3. A pass records both the check definition's hash and the checked source revision. The runner matches the live workspace revision again when it issues the verdict. An unrelated green result, missing evidence or a changed source version cannot authorize a pass.
4. One retry is available after an acceptance failure, using the remaining time and the arguments that failed. A launcher failure, model timeout, missing check or invalidated evidence stops the run with a reason. The overall budget is 120 seconds per trial, with a 65-second cap per model attempt and up to 5 seconds reserved for the verifier.
5. The JSONL rows include elapsed times, model token counts, per-tool calls and errors, check outcomes, and the retry or stop reason. Seconds per verified task divide all trial time by the number of verified tasks. Wait for an idle Splash server is tracked separately. Tool choice still needs a task-specific rule or a reviewer to assess it.

The three fixtures are isolated Python command-line programs. The verifier expects each temporary workspace to contain only `app.py`. Both models use local-agent with medium thinking and the same fixture-specific reproduction tool. The tool displays observed output. The verifier runs its own probes and compares their outputs with the fixed acceptance values. This opt-in runner covers one narrow job from reproduction through verification. It is separate from the interactive agent's test reminder.

```bash
python3 -B bench/agent/test_verified_bugfix.py
python3 -B bench/agent/verified_bugfix.py qwen36 --repeats 3
python3 -B bench/agent/verified_bugfix.py iq2 --repeats 3
python3 -B bench/agent/verified_bugfix.py qwen36 --control irrelevant-green
python3 -B bench/agent/verified_bugfix.py qwen36 --control stale-green
```

Select the matching model in Splash before each live command. Repeat the two control commands with `iq2` for Qwen4. To run the deterministic tests, macOS must provide `sandbox-exec`. To run the live pilot, use the [repo launcher setup](../../docs/INSTALL.md).
