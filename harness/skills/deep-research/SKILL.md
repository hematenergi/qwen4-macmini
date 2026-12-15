---
name: deep-research
description: Investigate a multi-source question by checking primary evidence, resolving conflicting accounts, and stating what remains uncertain. Use for a substantial research brief, a comparison, or a disputed explanation.
---

1. **Set the scope.** Turn the request into two or three decisive questions. Pin down the period, population, and units where they matter. Start with the question whose answer could most change the conclusion.
2. **Find and read evidence.** Use `search_web` to locate primary records, then use `open_page` with a short `search` phrase to read the relevant passages. Use bounded `read` calls for supplied files. For each important finding keep the source, date, scope, and passage. Search snippets guide where to look. Cite the sources you actually read.
3. **Challenge the first answer.** Check for corrections and seek the strongest independent evidence that could change it. Two accounts based on the same underlying record count as one. When figures differ, compare dates, definitions, and denominators before picking a value. For a causal or prospective question, state two testable explanations with different predictions, then run the most useful check.
4. **Write the brief.** Lead with the answer at the scope the evidence supports. Keep a broader claim open when the records cover only a subset. After each material finding, include the exact link from the source you opened. Label any inference and name the gap that could change the answer. Stop once further accessible sources are unlikely to change the conclusion. If the harness stops web access, finish with the evidence already collected and leave unresolved conclusions open.
