# Verified bugfix pilot with a longer time limit

December 15, 2026. Both models ran the same three synthetic bugfixes three times with a 180-second cap per model attempt and 300 seconds per trial. The [65-second pilot](verified-bugfix.md) is recorded separately.

| Model | Verified | Retries | Timeouts | Wrong answers | Other failures | Median trial (s) | Seconds per verified task |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Qwen3.6 UD-Q2_K_XL | 9/9 | 0 | 0 | 0 | 0 | 31.4 | 29.0 |
| Qwen4 UD-IQ2_M | 9/9 | 0 | 0 | 0 | 0 | 46.6 | 53.3 |

### Misses

All 18 trials reached `Verified` on their first attempt.

### Comparison with the 65-second pilot

| Model | Verified at 65 s | Verified at 180 s | Seconds per verified task at 65 s | Seconds per verified task at 180 s |
| --- | ---: | ---: | ---: | ---: |
| Qwen3.6 UD-Q2_K_XL | 9/9 | 9/9 | 25.3 | 29.0 |
| Qwen4 UD-IQ2_M | 6/9 | 9/9 | 78.6 | 53.3 |

All three Qwen4 misses in the 65-second pilot were model timeouts (repeat 1 `inventory-count`, repeat 2 `pickup-window`, repeat 3 `pickup-window`). Those attempts ended before the acceptance check could judge the final source.

Verified Qwen4 trials with a model attempt longer than 65 seconds included repeat 1 `pickup-window` (112.9 s total), repeat 2 `inventory-count` (86.8 s total).

### Procedure

The rerun used the public macOS launcher, the same checkout harness, the same fixture prompts and reproduction tool, fresh workspaces, medium thinking, and an observed output-token cap of 16,384. We checked each starting source hash and acceptance check ID against the earlier pilot. The runner allows one retry after a failed acceptance check, capped by the time left in the trial. Splash was sampled every two seconds during the benchmark. The samples showed at most one active request and zero requests waiting for concurrency. The launcher defaults are 65 seconds per attempt and 120 seconds per trial.

Seconds per verified task divide total trial time, including failures and retries, by the number of verified tasks. The count includes each trial once. The timer covers the launcher, tools and acceptance checks. Model switching falls outside the trial timer. The [per-run results](verified-bugfix-extended.jsonl) report the wait for idle Splash separately. The results cover three small fixtures and the stated time limits.

```bash
python3 -B bench/agent/verified_bugfix.py qwen36 --repeats 3 --attempt-seconds 180 --trial-seconds 300
python3 -B bench/agent/verified_bugfix.py iq2 --repeats 3 --attempt-seconds 180 --trial-seconds 300
```
