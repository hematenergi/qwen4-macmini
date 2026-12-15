# Replaying a frozen reproduction against the original source

This synthetic prototype checks whether a patch changes the outcome of an agent-style reproduction. Its `Verified` verdict applies to that check and source revision. The check author still has to connect the assertion to the reported symptom.

The [runner](../../bench/agent/repro_replay.py) captures the original source and the check before edits. A baseline must fail with an assertion raised by the check. The runner tests the final source and then runs the frozen check twice on fresh copies of the original source. Both replays must reproduce the assertion signature. That signature covers the exception type, function, line and message within the frozen check. The runner compares the current source and check with the evaluated versions before issuing its verdict. The trials use local Python with network access and file writes denied inside the check process. Reports contain outcomes, fingerprints and elapsed time.

| Synthetic control | Observed result |
| --- | --- |
| A behavior check fails, passes after a fix that adds a source file, and fails with the original signature in the replay | Verified |
| The initial check already passes | Not verified |
| The check is changed after its baseline | Not verified |
| The old version cannot import an API that the new check requires | Not verified |
| The replay fails with a different assertion or an import error | Not verified |
| The two replay outcomes diverge | Not verified |
| Source changes after a passing final check | Not verified |
| A check tests source spelling while user-visible behavior is still wrong | Verified for that check |

The last control is a deliberate limit. A check can depend on the patch and still miss the bug. Two replays also detect only the instability they observe. A real repository would need deliberate separation of source and test inputs, a stable test environment and a way to handle changes made outside the agent. This prototype uses flat Python fixture folders and a separate assertion check. It is an opt-in experiment.

The [regression suite](../../bench/agent/test_repro_replay.py) passed 10 of 10 tests. It runs the behavioral and import controls as local subprocesses and injects replay disagreements to test the verdict deterministically.
