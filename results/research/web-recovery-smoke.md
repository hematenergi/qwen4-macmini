# When a web source fails

The launcher gives a failed source a chance to recover. Three web failures without a successful source read or navigation close web acquisition for that turn. Search hits are leads and leave the failure count in place. Research runs also have a 12-call ceiling so a chain of individually successful navigation steps cannot run indefinitely. First-party page and search tools execute in order, so a batch cannot send a later request past the cutoff. Other tracked parallel calls reserve a failure slot before they are sent. The next user turn starts fresh.

The harness checkpoints references to source tool results in the local session. At the cutoff it records the reason and asks the model to finish with the evidence it has. A model abort is a separate status, with an abort signal recorded when Pi exposes one. The record can show an interruption without identifying what initiated it.

## Synthetic launcher controls

- **Cutoff.** Open a fictional ferry bulletin, then encounter a `403`, a `404`, and a `410`. The fifth request must never reach the fixture server. The answer should still give the date from the bulletin.
- **Batch.** Submit the same five requests together. The fifth must still be withheld after the third failure.
- **Fallback.** A readable bulletin follows two errors. It resets the failure count, so the last source can still be reached after another error.
- **Cancellation.** A test extension aborts the turn after the bulletin is read. The checkpoint survives and the final record distinguishes the abort from a web cutoff.

The launcher reached the fifth URL before the guard was installed. An early guard also admitted that URL when the calls arrived as a batch. The retained revision passed all four controls on each launcher with Qwen3.6. Both batch controls issued five tool calls and sent only the first four to the fixture server. A forced abort preserved the source checkpoint on both launchers. The public deterministic harness suite passed 39 of 39.

All 18 recorded trials used synthetic loopback responses. The records include earlier failures, fixture request names and result summaries. Runs from the private launcher carry the label `private-launcher`. [Run records](qwen36-web-recovery-smoke.jsonl)

With Qwen3.6 UD-Q2_K_XL loaded in Splash, run each case through the checkout launcher.

```bash
python3 -B bench/harness/research_recovery_smoke.py bin/local-agent --case cutoff
python3 -B bench/harness/research_recovery_smoke.py bin/local-agent --case batch
python3 -B bench/harness/research_recovery_smoke.py bin/local-agent --case fallback
python3 -B bench/harness/research_recovery_smoke.py bin/local-agent --case cancel
```
