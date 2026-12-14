# Generation throughput on the 24 GB M4 Mac mini

## Qwen4 decoding trial

December 14, 2026. Splash 1.8.1 in High Performance mode. Each variant generated 500 tokens on six requests: two code, two prose, and two with about 15.8K input tokens. Both used the internal n-gram table. IQ2_M's main file was on the external USB SSD, and Q4_K_M's was on internal storage. The setup varied both the quant and the main-file location, so the comparison cannot isolate a storage effect.

| Variant | Mean generation tok/s | Observed range | Requests |
|---|---:|---:|---:|
| UD-IQ2_M | 42.3 | 37.1–48.4 | 6 |
| UD-Q4_K_M | 28.8 | 25.5–30.9 | 6 |

| Variant | Workload | Repeat | Input tokens | Output tokens | First token (s) | Generation (tok/s) | Wall time (s) |
|---|---|---:|---:|---:|---:|---:|---:|
| UD-IQ2_M | Code | 1 | 41 | 500 | 1.2 | 37.1 | 15 |
| UD-IQ2_M | Code | 2 | 45 | 500 | 0.3 | 48.4 | 11 |
| UD-IQ2_M | Prose | 1 | 41 | 500 | 1.1 | 38.6 | 14 |
| UD-IQ2_M | Prose | 2 | 46 | 500 | 0.4 | 42.4 | 12 |
| UD-IQ2_M | Long context | 1 | 15759 | 500 | 35.7 | 41.0 | 48 |
| UD-IQ2_M | Long context | 2 | 15763 | 500 | 35.4 | 46.5 | 46 |
| UD-Q4_K_M | Code | 1 | 41 | 500 | 1.0 | 30.9 | 17 |
| UD-Q4_K_M | Code | 2 | 45 | 500 | 1.4 | 30.8 | 18 |
| UD-Q4_K_M | Prose | 1 | 41 | 500 | 1.4 | 29.8 | 18 |
| UD-Q4_K_M | Prose | 2 | 46 | 500 | 1.3 | 25.5 | 21 |
| UD-Q4_K_M | Long context | 1 | 15759 | 500 | 35.6 | 26.7 | 54 |
| UD-Q4_K_M | Long context | 2 | 15763 | 500 | 35.7 | 29.0 | 53 |

In the trial, the long prompts took about 35–36 seconds to reach the first token. Decode throughput describes the generation phase. Prompt processing and tool calls also matter for daily work. The owner separately observed about 13 tok/s for Q4_K_M in daily use. That observation drove its exclusion from the later agent comparison.

GSQ-RCO-IQ3_XXS had no dedicated decoding trial in these records. Its available speed measurement is [end-to-end task wall time](report.md#storage-and-elapsed-time).

## Earlier Qwen3.6 baseline

December 13, 2026, using Qwen3.6 UD-Q2_K_XL from the external SSD. The short prompts were capped at 384 output tokens and the long prompt at 256. The long prompt contained 16,497 input tokens. These workload results use medians. Keep the different protocol in mind when comparing them with the Qwen4 numbers.

| Workload | Generation median (tok/s) | Time to first token | Requests |
|---|---:|---:|---:|
| Short code | 93.2 | 0.2 s | 3 |
| Short prose | 78.3 | 0.2 s | 3 |
| Long prompt | 84.3 | 33 s | 2 |

Individual short-code rates were 93.2, 87.2, and 99.0 tok/s. The short-prose rates were 79.8, 78.3, and 74.1 tok/s. The long-prompt run reported an effective prompt-read rate of 498 tok/s, calculated from input tokens divided by time to first token.
