# Replaying a frozen reproduction against the original source

This synthetic prototype verifies three signals about a check and a source revision.

1. **Symptom.** Supply the observed and expected values from the task report before editing. The runner instruments a single equality assertion and compares its actual operands with those trusted values. It strips custom assertion messages and reports only whether the typed operands matched.
2. **Execution.** The same check must pass on final source and execute at least one changed line in the traced Python process. The line diff uses significant tokens and nesting depth, ignoring comments, docstrings and empty lines.
3. **Replay.** The frozen check must reproduce the original assertion twice on fresh copies of the original source. The signature covers the assertion function, line, operator and typed operands. The runner checks the current source and check again before issuing its verdict.

The [runner](../../bench/agent/repro_replay.py) uses temporary copies and runs local Python with file writes and networking denied inside the check process. Reports contain outcomes, digests, changed and executed line counts or locations, and elapsed time. The operand values and test output are omitted.

| Synthetic control | Observed result |
| --- | --- |
| A behavior check fails, passes after a fix that adds a source file, and fails with the original signature in replay | Verified |
| The initial check already passes, the assertion compares values unrelated to the required symptom, or the check changes after its baseline | Not verified |
| Replay reaches a stable assertion with the wrong signature | Not verified |
| A check cannot import a required API, the assertion form is unsupported, or replay results diverge | Unchecked |
| The check reads the changed source as text, or runs only unchanged lines in the changed file | Not verified |
| The patch only deletes a line or changes comments, a docstring and whitespace | Unchecked |
| Only a subprocess executes the changed line, or the fixture includes a non-Python file | Unchecked |
| Source changes after a passing final check | Not verified |
| A version assertion repeats the expected symptom in its custom message | Not verified |
| A comparison derives the same typed values from an unrelated version constant | Verified for that check |

The [regression suite](../../bench/agent/test_repro_replay.py) passed 21 of 21 tests. Before tracing was added, the source-spelling check incorrectly received `Verified` even with the symptom requirement active. It now receives `Not verified` with reason `changed_line_not_observed`.

Execution and replay establish that an observed path and check depend on the patch. The operands show what the check actually compared. An unrelated calculation can still produce the same values while executing a changed line. Establishing relevance calls for identifying the user-visible behavior or using an independent acceptance check. Two replays detect only the instability they observe.

For a deletion-only fix, this gate reports `Unchecked` with `no_executable_change` when the final source offers no changed line to trace. Config and data changes need an adapter that observes their effect. The tracer observes one Python thread. Coverage in another thread, a subprocess or another language needs a separate adapter. Use `Unchecked` when the gate cannot judge the check. Use `Not verified` when evaluable evidence fails a requirement. Report coverage as judged tasks divided by all tasks, and the pass rate among judged tasks. Operational seconds per verified task still include time spent on unchecked attempts.

For a private launcher trial, keep the gate off by default. An opt-in extension can call a fixed Python entry point through the existing process helper, using bounded JSON on standard input, a fixed working directory and a timeout. The process helper needs an opt-in input pipe for that request. The JavaScript extension should retain the trusted pre-edit symptom and bind the response to the final workspace fingerprint. This synthetic prototype exposes a Python API for the two phases.

## Private launcher design

Keep this gate opt-in and off by default. Capture the project fingerprint and trusted expected operands before the first source edit. Freeze the repro once it produces the failing runtime comparison. Pass the frozen evidence and the final revision to an allowlisted Python entry point in a disposable local workspace. Keep the request and response schema bounded and versioned. Run with a timeout and treat a missing, interrupted or unsupported result as `Unchecked`.

The edit-cycle extension remains responsible for the live workspace revision. After the Python result arrives, compare the reported source and check fingerprints with the live files before displaying a verdict. Retain the existing path for registered project checks and record which gate produced each verdict. Record model reload time separately before evaluating local routing policies. Repo code stays local.
