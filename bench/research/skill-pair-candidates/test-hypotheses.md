---
name: test-hypotheses
description: Test competing explanations with one discriminating check.
---

Use for an observed outcome with competing causes or for a proposed mechanism that could fail. For a factual lookup with a direct record, verify the claim first. A question about prospects needs a test of the mechanism, such as whether customers come back without prompting.

1. State the observation and the unknown. Write two plausible explanations. Before making the decisive tool call, state what each predicts for the same observation and what outcome could weaken it. If both predict the same result, pick another check.
2. Choose the closest available record of the event used in that prediction. For a known web record call `open_page({"url":"<record URL>","search":"<short literal phrase>"})`. For a supplied artifact call `read({"path":"<trace file>","offset":1,"limit":80})`. If several known records are offered and the task asks for one read, choose the one whose possible results distinguish the explanations.
3. Check what the record actually covers. A missing entry can be evidence of absence only when the relevant period or message range is complete. A tool response can show what was retrieved. To check delivery to a model, inspect the actual provider input for that attempt. If an input excerpt is missing and coverage is partial, delivery stays unknown.
4. Report the observation, each prediction, the result and which explanation it supports or weakens. If the check is blocked or inconclusive, leave both explanations open and name the smallest missing record or measurement that could resolve them.

Fictional example. A model ignored a cancellation clause. One explanation predicts the clause is absent from the provider input. The other predicts it is present. Open the provider input for the failed attempt. A fetch log listing the clause would establish acquisition. A complete provider record showing the clause would establish delivery while leaving the reason for ignoring it open.
