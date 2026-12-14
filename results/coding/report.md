# Qwen4 quantization comparison on a 24 GB Mac mini

**Measured on December 14, 2026.** Each retained variant ran the same six synthetic medium coding tasks in three rounds and the same 25 small agent tasks in one round.

| Variant | Medium round 1 | Medium round 2 | Medium round 3 | Small baseline | Truncations |
|---|---:|---:|---:|---:|---:|
| [UD-IQ2_M](qwen4-iq2.jsonl) | 6/6 | 6/6 | 6/6 | 24/25 | 0 |
| [GSQ-RCO-IQ3_XXS](qwen4-gsq.jsonl) | 6/6 | 6/6 | 6/6 | 23/25 | 0 |

The medium set hit its ceiling for both variants. Both missed the small task `version`, and GSQ also missed `duration`. One small-task difference from one round provides too little evidence for a quality ranking.

The historical launcher used its default thinking level. The captured requests reported `reasoning_effort: medium` and a 16,384-token output limit on all 629 requests from the two retained variants. The runner recorded model messages ending with `stopReason: length`. None occurred in these runs.

The JSONL field names and task IDs were translated for publication. The original prompts and harness differ from this release. No published score was recomputed with the English fixtures.

## Storage and elapsed time

The repo and harness workspace were on the external USB SSD. Both retained variants' main weight files were on that SSD, and their shared auxiliary table resolved to internal storage. The storage setup was observed. No internal-versus-external A/B was run.

Median elapsed time per medium task was 129.1 seconds for UD-IQ2_M and 113.7 seconds for GSQ. For small tasks the medians were 56.0 and 65.7 seconds, respectively. These wall times include tool calls. The [decoding trials](throughput.md) report generation throughput and first-token latency separately.

## Installed file sizes

On December 14, 2026, a filesystem metadata check read the logical file sizes in bytes and resolved the symlinks for both local GGUF pairs.

| Variant | First file, external SSD | Second file, internal SSD | Total referenced |
|---|---:|---:|---:|
| UD-IQ2_M | 15,092,736,096 | 11,520,258,240 | 26,612,994,336 |
| GSQ-RCO-IQ3_XXS | 15,537,914,144 | 11,520,258,240 | 27,058,172,384 |

Both second-file paths resolved to the same on-disk n-gram table. The GSQ entry in Splash displayed 16 GB, consistent with rounding its first file alone. The two pairs refer to 42,150,908,480 unique bytes together. Sizes cover the two model GGUFs per variant. The check did not include separate vision files, caches, or runtime memory. The installed GSQ used the shared Unsloth table, whereas the ISTA-DASLab model card reports its scores with a BF16 table. [ISTA-DASLab evaluation setup](https://huggingface.co/ISTA-DASLab/Qwen4-35B-A3B-GSQ-RCO-GGUF#smaller-n-gram-table)

## Incomplete and preliminary evidence

- The owner excluded UD-Q4_K_M for daily-work speed after observing about 13 tokens per second on this Mac. Three medium tasks completed and passed before cancellation. The [incomplete run](qwen4-q4-incomplete.jsonl) supports no conclusion about relative quality.
- [IQ2_M without thinking](qwen4-iq2-off.jsonl) passed 24 of 25 small tasks and two of two completed medium tasks before the protocol changed. The earlier [off pilot](qwen4-iq2-off-pilot.jsonl) used a different prompt format.
- The [Haiku pilot](haiku-pilot.jsonl) stopped at an expired OAuth session before scoring.
