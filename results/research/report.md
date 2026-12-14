# Research comparison with Sol medium

**December 14, 2026 · Two rounds per model and exercise.** Qwen4 UD-IQ2_M and Qwen3.6 UD-Q2_K_XL used the revised research skill with thinking off. GPT-6.2 Sol used medium reasoning. The cloud client received synthetic prompts only. The holdout supplied fictional records in the prompt. The web exercise used synthetic questions referencing RFC 9110, PEP 584, and WCAG 2.2.

| Model | Fictional holdout | Public-source exercise | Holdout seconds | Web seconds |
|---|---:|---:|---:|---:|
| [Sol medium holdout](sol-holdout-baseline.jsonl) · [web](sol-web-final-baseline.jsonl) | 9/9, 9/9 | 6/6, 6/6 | 9.1, 9.5 | 24.5, 27.9 |
| [Qwen4 holdout](qwen4-holdout-skill-off.jsonl) · [web](qwen4-web-final-skill-off.jsonl) | 9/9, 9/9 | 6/6, 4/6 | 53.0, 42.4 | 136.0, 157.4 |
| [Qwen3.6 holdout](qwen36-holdout-skill-off.jsonl) · [web](qwen36-web-final-skill-off.jsonl) | 8/9, 9/9 | 4/6, 4/6 | 54.7, 81.5 | 75.5, 79.5 |

A claim passes when both its value and its primary-source set match the rubric. Source opening is stored as a separate observation. Timings are wall time per complete packet, including tool calls.

The published runner uses English tool and response field names. These scores come from the earlier harness revision, so a run with this release is a new measurement.

## What failed

- **Interpretation with evidence supplied.** In Qwen3.6's first holdout round, the archive's originally reported value was wrong with the correct citation. The packet supplied both original and revised records. The second round passed all nine claims.
- **Web citation.** All six web values matched in every round for all three models. Both Qwen3.6 rounds and the second Qwen4 round missed the expected source for both HTTP claims. The records show the failed source comparison and no matching observed opening for those claims. They cannot establish whether a relevant passage reached the model or whether the model read it and selected a different citation.
- **Observed retrieval.** Qwen3.6's first web round logged four searches, no successful page openings, and no excerpts. Its second logged five openings and excerpts, and four claims matched opened citations. Qwen4 matched six and four opened citations. Sol matched two in each round. Tool traces differ across clients and an observed URL opening does not establish which passage reached the model.

## Verdict

Stable parity with Sol medium was not demonstrated. Qwen4 matched Sol on the supplied-evidence holdout across both rounds. Neither local model reproduced Sol's web citation score across both rounds, and both took longer on these tasks. The last web exercise repeated the same three topics, so transfer to unfamiliar web topics remains untested. The new packets were evaluated with one additional skill revision. An extra revision tuned to the repeated HTTP questions would give little evidence of transfer. These runs also leave open the effect of default local thinking and the cause of the historical Qwen4 zero scores.
