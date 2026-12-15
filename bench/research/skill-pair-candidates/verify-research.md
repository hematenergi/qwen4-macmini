---
name: verify-research
description: Check specific claims against the primary record.
---

Use for dates, amounts, current facts, and comparisons where a record can support or contradict a claim. For a broad investigation with several unresolved questions, use `deep-research`. For a cause that still needs testing after the facts are established, use `test-hypotheses`.

1. Break the answer into claims. Record the period, population, place, definition, and units each one requires. For a change over time, find the exact record for each side of the comparison.
2. Find primary sources with `search_web({"query":"<issuer> <measure> <period> correction"})`. Open a known URL directly with `open_page({"url":"<record URL>"})`, or include `"search":"<short literal phrase>"` for a long source. Continue with the offset supplied by the tool when necessary. For a supplied file use `read({"path":"<file>","offset":1,"limit":80})` and keep the relevant passage.
3. Check the event, publication, effective and correction dates where they matter. Use a correction for the same scope and period it replaces. Leave unaffected baseline records in place. A broad total or a newer publication can still be the wrong record. Before calculating rates, match each numerator to its own denominator. Subtract rates for a percentage-point change. If the question asks for relative change, divide the difference by the baseline.
4. Check each value and its citation before answering in the requested format. Open both sources used in a comparison. A search snippet or a link that repeats a superseded figure cannot establish the current claim. If a source is unreachable, a denominator is missing, or two governing records still conflict, state which claim remains unresolved and what would settle it.

Fictional example. A library logged 18 renewals out of 60 memberships in April. A correction changes May's figure from 24 out of 60 to 21 out of 70. The May rate is 30%, unchanged from April by 0 percentage points. Cite the May correction and the April record, even if both periods appear in the provisional release.
