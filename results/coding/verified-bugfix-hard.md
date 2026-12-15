# Screening harder verified-bugfix fixtures

The [longer-cap pilot](verified-bugfix-extended.md) reached 9/9 on both models. This pilot uses three new synthetic CLI failures with interacting defects across two files. Each initial program reproduces its reported failure. The host checks pass after applying both reference repairs and fail when either reference file is applied alone.

| Fixture | Defects exercised | Screening passes | Selected |
| --- | --- | ---: | --- |
| `booking-capacity` | Pointwise capacity on half-open intervals and moves that preserve the old reservation on rejection | 0/2 | Yes |
| `refund-rounding` | Integer coupon allocation, deterministic remainder ties, and multiple partial refunds | 0/1 | Yes |
| `expiring-inventory` | Expiry boundaries, allocation order, atomic sales and idempotent returns | 0/1 | Yes |

### Screening

Screening selected 3 of 3 fixtures and screened out 0. A single final miss within three trials qualified a fixture. The candidate set and acceptance probes were fixed before screening. Selection targets weaknesses seen on this small set, so the result applies to the selected fixtures.

Screening stopped after every candidate had already met the selection rule. Later screening repeats were unnecessary for that decision.

### Fresh comparison

Both models ran three fresh repeats on each selected fixture. The screening runs are excluded from the comparison totals.

| Model | Verified | Timeouts | Wrong answers | Other misses | Retries | Seconds per verified task |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Qwen3.6 UD-Q2_K_XL | 0/9 | 9 | 0 | 0 | 2 | - |
| Qwen4 UD-IQ2_M | 1/9 | 8 | 0 | 0 | 0 | 1595.2 |

Under this budget Qwen3.6 verified 0 and Qwen4 verified 1. Three repeats per fixture is a small sample drawn from the selected cases.

Splash took 26.0 seconds to switch from idle Qwen3.6 to Qwen4 IQ2_M and advertise it as ready. This is one observed switch and is outside the trial timer.

Qwen3.6 ran first. Both models used the same public launcher, medium thinking, the same reproduction tool and acceptance commands, and fresh workspaces. The attempt cap was 180 seconds, and the trial cap was 300 seconds with one retry after a failed acceptance check. Times include all trial attempts and checks. Model switching and wait for idle Splash are outside that timer.

### Misses by repeat

| Phase | Model | Case | Repeat | Classification | Runner reason |
| --- | --- | --- | ---: | --- | --- |
| screening | Qwen3.6 UD-Q2_K_XL | `booking-capacity` | 1 | Timeout | `agent_timeout` |
| screening | Qwen3.6 UD-Q2_K_XL | `refund-rounding` | 1 | Timeout | `agent_timeout` |
| screening | Qwen3.6 UD-Q2_K_XL | `expiring-inventory` | 1 | Timeout | `agent_timeout` |
| screening | Qwen3.6 UD-Q2_K_XL | `booking-capacity` | 2 | Timeout | `agent_timeout` |
| comparison | Qwen3.6 UD-Q2_K_XL | `booking-capacity` | 1 | Timeout | `agent_timeout` |
| comparison | Qwen3.6 UD-Q2_K_XL | `refund-rounding` | 1 | Timeout | `agent_timeout` |
| comparison | Qwen3.6 UD-Q2_K_XL | `expiring-inventory` | 1 | Timeout | `agent_timeout` |
| comparison | Qwen3.6 UD-Q2_K_XL | `booking-capacity` | 2 | Timeout | `agent_timeout` |
| comparison | Qwen3.6 UD-Q2_K_XL | `refund-rounding` | 2 | Timeout | `agent_timeout` |
| comparison | Qwen3.6 UD-Q2_K_XL | `expiring-inventory` | 2 | Timeout | `agent_timeout` |
| comparison | Qwen3.6 UD-Q2_K_XL | `booking-capacity` | 3 | Timeout | `agent_timeout` |
| comparison | Qwen3.6 UD-Q2_K_XL | `refund-rounding` | 3 | Timeout | `agent_timeout` |
| comparison | Qwen3.6 UD-Q2_K_XL | `expiring-inventory` | 3 | Timeout | `agent_timeout` |
| comparison | Qwen4 UD-IQ2_M | `booking-capacity` | 1 | Timeout | `agent_timeout` |
| comparison | Qwen4 UD-IQ2_M | `refund-rounding` | 1 | Timeout | `agent_timeout` |
| comparison | Qwen4 UD-IQ2_M | `expiring-inventory` | 1 | Timeout | `agent_timeout` |
| comparison | Qwen4 UD-IQ2_M | `booking-capacity` | 2 | Timeout | `agent_timeout` |
| comparison | Qwen4 UD-IQ2_M | `refund-rounding` | 2 | Timeout | `agent_timeout` |
| comparison | Qwen4 UD-IQ2_M | `booking-capacity` | 3 | Timeout | `agent_timeout` |
| comparison | Qwen4 UD-IQ2_M | `refund-rounding` | 3 | Timeout | `agent_timeout` |
| comparison | Qwen4 UD-IQ2_M | `expiring-inventory` | 3 | Timeout | `agent_timeout` |

### Attempt outcomes

A wrong-answer attempt can be followed by a retry that times out or passes. The trial totals above use the final verdict.

| Model | Passed acceptance attempts | Wrong answer attempts | Attempt timeouts | Other attempts |
| --- | ---: | ---: | ---: | ---: |
| Qwen3.6 UD-Q2_K_XL | 0 | 2 | 9 | 0 |
| Qwen4 UD-IQ2_M | 1 | 0 | 8 | 0 |

The [raw records](verified-bugfix-hard.jsonl) preserve per-attempt results and final verdicts. A wrong answer required a failed acceptance check. A timeout did not supply a completed verdict about the proposed fix.
