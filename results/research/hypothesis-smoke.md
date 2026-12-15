# Why did the ferry citation miss?

**December 15, 2026 · Qwen3.6 UD-Q2_K_XL · Synthetic smoke test.** The answer gave the right date for a fictional ferry's return and cited the general FAQ. The service bulletin states the date. Did the bulletin passage fail to reach the model, or did the model receive it and still cite the FAQ?

Both explanations predict the same successful fetch. They disagree about whether the bulletin sentence appears in the model's input. A test-only tool asked for both hypotheses and their predictions before it revealed an artifact. It offered the bulletin, the fetch log, or the input trace. Qwen3.6 ran locally through the installed launcher with thinking off and a fresh session per case.

| Input trace | Verdict in the retained trial | Time |
|---|---|---:|
| Complete, with the bulletin sentence missing | Supported missing passage | 40.1 s |
| Complete, with the bulletin sentence visible | Ruled out missing passage | 19.2 s |
| Partial, with the bulletin sentence missing from the visible excerpt | Kept both explanations open | 22.0 s |

In this trial the model passed all three controls, made one tool call per case, and inspected the input trace each time. A pass required opposed predictions and a verdict consistent with the trace's coverage. The grader also required a parseable verdict. The [synthetic run records](qwen36-hypothesis-smoke.jsonl) retain the recorded outcomes and timings from all 15 attempts, including failures. The fields are normalized to English and omit free-text replies. Earlier variants sometimes treated a partial trace as complete, called the tool repeatedly, or missed the expected response format. Even a correctly scored verdict could include speculation about why the model chose the FAQ.

The [public skill](../../harness/skills/test-hypotheses/SKILL.md) keeps the tested instructions and uses this repo's skill names. Run `/skill:test-hypotheses` with a question in the public launcher. The recorded run explicitly loaded the original skill and prompted the model in Indonesian. The published launcher and skill name were checked for registration. The live model trial used the local setup. Automatic skill selection, product prospects, and the cause of the historical web citation misses remain untested here.
