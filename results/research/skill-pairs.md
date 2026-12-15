# Do longer skill instructions help Qwen3.6?

The longer `deep-research` text was the only candidate that passed more often. It passed all three tries. The original passed two. The original failed once to mark the citywide figure as unknown after the city register returned a 404. The candidate is now the repository's `deep-research` skill.

| Skill | Original passes | Candidate passes | Original median (s) | Candidate median (s) | Skill bytes | Text in harness |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `check-layout` | 3/3 | 3/3 | 17.72 | 19.98 | 572 → 1,862 | Original |
| `deep-research` | 2/3 | 3/3 | 30.08 | 24.30 | 1,698 → 2,373 | Candidate |
| `test-hypotheses` | 0/3 | 0/3 | 27.56 | 26.01 | 1,398 → 2,017 | Original |
| `verify-research` | 3/3 | 3/3 | 18.64 | 16.33 | 1,976 → 2,104 | Original |

Both versions of `test-hypotheses` failed every whole-task attempt. Each version made multiple successful reads in every attempt, and neither returned the two opposing predictions in the requested form. The candidate correctly left delivery unknown in two of three attempts, compared with one of three for the original. The layout and claim-verification cases had equal pass counts. The rule set before testing kept the original in all three ties.

All 24 attempts ended normally. The gain was one passed attempt on one fictional case.

## What the test covers

Each skill had one fictional case. The layout case used real Chromium captures and selector measurements at two widths. The research cases used public harness tools against loopback records. The evidence is limited to one model, preselected sources and the graded actions and answers. The hypothesis grader scores the final predictions and the source opened. A score of 3/3 leaves no room to show an improvement on that case.

The launcher used fresh workspaces and sessions, with the tested skill text as the only planned change within each pair. The run order alternated. The launcher default resolved to medium thinking and a 16,384-token output cap in the provider trace. Each run had 120 seconds. The timer covers the full run, including startup, prompt processing, generation and tools. First-response token counts cover the full request and include a separate count for tokens read from cache.

The [baseline texts](../../bench/research/skill-pair-baseline/), [candidate texts](../../bench/research/skill-pair-candidates/), [protocol](../../bench/research/skill_pair_protocol.md) and [runner and grader](../../bench/research/skill_pairs.py) reproduce the comparison. The [raw rows](qwen36-skill-pairs.jsonl) record the outcome and each check for every attempt. All tasks ran on the local model.
