---
name: deep-research
description: Investigate a question that requires several sources.
---

Use when a conclusion has several dependencies, credible sources disagree, or a comparison needs independent evidence. For a single checkable claim, use `verify-research`. When competing explanations are the central question, use `test-hypotheses` for the decision test.

1. State the question and the period, place, population, and units that set its scope. Start with the claim whose answer could change the conclusion. Identify the record that would establish the requested scope before collecting supporting detail.
2. Find primary records with `search_web({"query":"<publisher> <record> <period>"})`. When the source URLs are supplied, open them directly. On a long record call `open_page({"url":"<record URL>","search":"<short literal phrase>"})`, then repeat with the returned `offset` if needed. If the literal search misses, try a shorter term or read a bounded section. For supplied files use `read({"path":"<file>","offset":1,"limit":80})` and continue from the relevant line. Keep the exact URL, passage, period and scope for each claim you use.
3. Look for a correction and for an independent record that could change the answer. Multiple articles quoting the same register still amount to one record. If a statistic differs, compare definitions, denominators, dates, and coverage before calculating or choosing a figure. Check whether the pieces cover the whole population before aggregating them. If the full record is unavailable, keep results at their supported scope.
4. Do the arithmetic with a tool, not in your head: write the numerator, denominator, and units, then compute. Round only at the end and say how.
5. Stop when another source would not change the answer, or after about eight tool calls on one question. If you stop early, say which check is still missing and what it could change.
6. Give the conclusion, its key supporting passages or exact links, and any inference that remains open. A headline, working URL, or error-free fetch can still lack the relevant passage. When access fails, name the missing record and the decision it prevents. Finish with what the accessible sources establish once further checks would leave the answer unchanged.

Report in this order: the answer in one sentence, the evidence per claim (link, passage, period, scope), the conflicts you found and how you resolved them, and what stays open.

Mistakes to avoid: counting repeated coverage of one source as several sources, mixing periods or denominators, aggregating parts that do not cover the whole, and presenting a partial record as the full answer.

Fictional example. A school district claims that music enrollment doubled across the county. A term-specific correction shows one school's original roster counted transfers twice. A different school's register is independent but covers only its students. Check the county register for the county claim. If it is unavailable, report the corrected school figures with their own citations and leave the county change unresolved.
