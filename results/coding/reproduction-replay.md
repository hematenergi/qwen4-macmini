# Replaying a frozen reproduction against the original source

This synthetic prototype verifies three signals about a check and a source revision.

1. **Symptom.** Supply the expected symptom from the task report before editing. The check must raise an assertion containing that exact text on the initial source. The runner matches the assertion message and reports only whether it matched.
2. **Execution.** The same check must pass on final source and execute at least one changed line in the traced Python process. The line diff uses significant tokens and nesting depth, ignoring comments, docstrings and empty lines.
3. **Replay.** The frozen check must reproduce the original assertion twice on fresh copies of the original source. The signature covers the exception type, function, line and message. The runner checks the current source and check again before issuing its verdict.

The [runner](../../bench/agent/repro_replay.py) uses temporary copies and runs local Python with file writes and networking denied inside the check process. Reports contain outcomes, digests, changed and executed line counts or locations, and elapsed time. The assertion contents and test output are omitted.

| Synthetic control | Observed result |
| --- | --- |
| A behavior check fails, passes after a fix that adds a source file, and fails with the original signature in replay | Verified |
| The initial check already passes, the assertion lacks the required symptom, or the check changes after its baseline | Not verified |
| The old version cannot import a required API, replay fails with a different assertion or import error, or replay results diverge | Not verified |
| The check reads the changed source as text, or runs only unchanged lines in the changed file | Not verified |
| The patch only deletes a line or changes comments, a docstring and whitespace | Not verified |
| Only a subprocess executes the changed line, or the fixture includes a non-Python file | Not verified |
| Source changes after a passing final check | Not verified |
| A check executes a changed version constant and repeats the expected symptom while the original behavior remains wrong | Verified for that check |

The [regression suite](../../bench/agent/test_repro_replay.py) passed 19 of 19 tests. Before tracing was added, the source-spelling check incorrectly received `Verified` even with the symptom requirement active. It now receives `Not verified` with reason `changed_line_not_observed`.

Execution and replay establish that an observed path and check depend on the patch. The symptom marker is still evidence supplied by the check. The counterexample exercises a changed line and reproduces the expected failure text without checking the reported behavior. Two replays detect only the instability they observe.

For a deletion-only fix, this gate reports `Not verified` with `no_executable_change` when the final source offers no changed line to trace. Config and data changes need an adapter that observes their effect. The tracer observes one Python thread. Coverage in another thread, a subprocess or another language needs a separate adapter. When an adapter cannot supply evidence, the verdict remains `Not verified` and the reason identifies the gap.

For a private launcher trial, keep the gate off by default. An opt-in extension can call a fixed Python entry point through the existing process helper, using bounded JSON on standard input, a fixed working directory and a timeout. The process helper needs an opt-in input pipe for that request. The JavaScript extension should retain the trusted pre-edit symptom and bind the response to the final workspace fingerprint. This synthetic prototype exposes a Python API for the two phases.
