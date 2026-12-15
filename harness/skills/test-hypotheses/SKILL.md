---
name: test-hypotheses
description: Build competing explanations for an observation or test the mechanism behind a product prospect with one discriminating experiment.
---

Use for an observed outcome with competing causes, or for a proposed mechanism that could fail. For a factual lookup with a direct record, verify the claim with `verify-research` first. For a question about prospects, test the mechanism, such as whether customers come back without prompting, instead of predicting the outcome.

1. Start with the question. Separate observations from interpretations and unknowns. For a prospect, name the mechanism and the condition it depends on, such as repeat use or recurring cash flow.
2. Write two specific, competing explanations before you look at the decisive result. For the same observation, state what each one predicts and what outcome would weaken it. If both predict the same result, pick another check.
3. Pick the closest available record of the event used in the prediction. For a known web record call `open_page({"url":"<record URL>","search":"<short literal phrase>"})`. For a supplied artifact call `read({"path":"<trace file>","offset":1,"limit":80})`. If several records are offered and the task asks for one read, choose the one whose possible results distinguish the explanations.
4. Check what the record actually covers. A missing entry counts as evidence of absence only when the relevant period or message range is complete. A tool response shows what was retrieved. To check what reached a model, inspect the actual input for that attempt. If an excerpt is missing and coverage is partial, record delivery as unknown and keep both explanations open.
5. Read the result against both predictions. Say which explanation gained support, which weakened, and which one the result cannot separate.
6. If the check is blocked or inconclusive, leave both open and name the smallest missing record or measurement that would settle it.

Report: the observation, each explanation with its prediction, the result, and the verdict (supported, weakened, ruled out, or open). State the limit of the conclusion in one sentence. For prospects, separate an untested assumption from a failed condition the mechanism needs.

Mistakes to avoid: choosing a test that both explanations pass, treating a successful fetch as proof of delivery, calling a missing entry absence when coverage is partial, and picking one explanation because it is simpler.

Fictional example. A model ignored a cancellation clause. One explanation predicts the clause is absent from the provider input. The other predicts it is present. Open the provider input for the failed attempt. A fetch log listing the clause establishes acquisition. A complete provider record showing the clause establishes delivery and leaves the reason it was ignored open.
