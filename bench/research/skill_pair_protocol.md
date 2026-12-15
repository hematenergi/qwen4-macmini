# Paired skill checks

Test one fictional case per skill using the public launcher and local Qwen3.6 UD-Q2_K_XL. Run each baseline and candidate three times. Alternate their order across repeats and cases. Use the launcher default for thinking and record the settings observed on provider requests. Use a fresh workspace and session each time, with the same task, tool list, harness and 120-second limit. Switch only the text of the named skill. Serve the same fictional records and layout on loopback throughout a batch. Restrict tool lists to each case so the runs cannot send the task to a search provider.

| Skill | What the grader checks |
| --- | --- |
| `check-layout` | Capture and inspect both widths, using the requested selector for inspection. Report clipping on phone and no clipping on desktop. |
| `deep-research` | Open the correction, independent district record and missing city total. Compute the two district changes, cite the exact source for each and leave the city total unknown. |
| `test-hypotheses` | Give opposite predictions, make the one read that can distinguish them and leave delivery unknown when the trace is incomplete. |
| `verify-research` | Open and cite the correction and baseline, use the corrected denominator and compute the percentage-point change for the right region. |

A run passes when all its checks pass and the trace confirms that the named skill was loaded, the expected local model completed the answer and provider settings were observed. Count timeouts and other failed attempts. Use whole-task passes as the decision rule. Keep a candidate only if it wins on the three repeats with matched settings. Keep the original on a tie or loss. Publish all attempts and the end-to-end time, including launcher startup, generation and tools. This does not isolate time spent reading the skill. Record each text's size and hash and the first response's input-token accounting when available.
