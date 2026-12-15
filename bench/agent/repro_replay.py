"""Test whether a frozen Python reproduction depends on the patch in synthetic fixtures."""
from dataclasses import asdict, dataclass
from hashlib import sha256
import json
import os
from pathlib import Path
import runpy
import stat
import sys
import tempfile

from tasks import JAIL


HERE = Path(__file__).resolve().parent
run_command = runpy.run_path(str(HERE / 'compare-quants.py'))['run_command']
MAX_FILE_BYTES = 128 * 1024
MAX_SOURCE_FILES = 32
CHECK_SECONDS = 5

WORKER = r"""
from contextlib import redirect_stderr, redirect_stdout
from hashlib import sha256
import json
from pathlib import Path
import runpy
import sys
import traceback

class DiscardOutput:
    def write(self, text):
        return len(text)

    def flush(self):
        pass

test_file = str(Path(sys.argv[1]).resolve())
sys.path.insert(0, str(Path.cwd()))
report = {"outcome": "check_error"}
discard = DiscardOutput()
with redirect_stdout(discard), redirect_stderr(discard):
    try:
        check = runpy.run_path(test_file)["check"]
    except Exception:
        pass
    else:
        try:
            completed = check()
        except AssertionError as error:
            frame = traceback.extract_tb(error.__traceback__)[-1]
            if frame.filename == test_file:
                fields = [type(error).__name__, frame.name, frame.lineno, str(error)]
                signature = sha256(json.dumps(fields, separators=(",", ":")).encode()).hexdigest()
                report = {"outcome": "assertion_failed", "signature": signature}
        except Exception:
            pass
        else:
            if completed is None:
                report = {"outcome": "passed"}
print(json.dumps(report))
"""


@dataclass(frozen=True)
class SourceSnapshot:
    files: tuple[tuple[str, bytes], ...]

    @property
    def revision(self):
        hashes = [(name, sha256(contents).hexdigest()) for name, contents in self.files]
        return sha256(json.dumps(hashes, separators=(',', ':')).encode()).hexdigest()


@dataclass(frozen=True)
class CheckResult:
    outcome: str
    seconds: float
    signature: str | None = None


@dataclass(frozen=True)
class Baseline:
    source: SourceSnapshot
    check: bytes
    result: CheckResult


def read_file(path):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as file:
        info = os.fstat(file.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ValueError('The fixture requires ordinary files.')
        contents = file.read(MAX_FILE_BYTES + 1)
        if len(contents) > MAX_FILE_BYTES:
            raise ValueError('Fixture file exceeds the size limit.')
        return contents


def take_snapshot(source):
    if source.is_symlink():
        raise ValueError('The source folder must not be a symlink.')
    files = []
    for item in source.iterdir():
        if len(files) == MAX_SOURCE_FILES or item.suffix != '.py':
            raise ValueError('Expected a small, flat Python source folder.')
        files.append((item.name, read_file(item)))
    if not files:
        raise ValueError('The source folder is empty.')
    return SourceSnapshot(tuple(sorted(files)))


def run_check(source, check):
    """Evaluate a single assertion check in a fresh copy of the fixture."""
    seconds = 0
    try:
        with tempfile.TemporaryDirectory(prefix='repro-replay-') as folder:
            root = Path(folder)
            work = root / 'source'
            work.mkdir()
            for name, contents in source.files:
                (work / name).write_bytes(contents)
            test = root / 'reproduction.py'
            test.write_bytes(check)
            code, stdout, _, seconds = run_command(
                ['/usr/bin/sandbox-exec', '-p', JAIL, sys.executable, '-I', '-S', '-B', '-c', WORKER, str(test)],
                work, {'PATH': '/usr/bin:/bin', 'LANG': 'en_US.UTF-8', 'TZ': 'UTC'}, '', CHECK_SECONDS)
        if code is None:
            return CheckResult('timeout', seconds)
        if code == 0:
            result = json.loads(stdout)
            return CheckResult(result['outcome'], seconds, result.get('signature'))
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return CheckResult('check_error', seconds)


def record_baseline(source, check):
    """Freeze source and check bytes and observe the initial result before editing."""
    if check.parent.resolve() == source.resolve():
        raise ValueError('Keep the reproduction outside the source folder.')
    initial = take_snapshot(source)
    frozen_check = read_file(check)
    return Baseline(initial, frozen_check, run_check(initial, frozen_check))


def verify_replay(before, source, check):
    """Check the final source, then repeat against the frozen pre-edit source."""
    evidence = {
        'status': 'Not verified',
        'check_hash': sha256(before.check).hexdigest(),
        'baseline_source': before.source.revision,
        'baseline': asdict(before.result),
        'final_source': None,
        'final': None,
        'replay_source': None,
        'replay': [],
    }
    if before.result.outcome != 'assertion_failed':
        return {**evidence, 'reason': 'baseline_' + ('check_passed' if before.result.outcome == 'passed'
                                                     else before.result.outcome)}
    try:
        if read_file(check) != before.check:
            return {**evidence, 'reason': 'check_changed'}
        final = take_snapshot(source)
    except (OSError, ValueError):
        return {**evidence, 'reason': 'input_unavailable'}

    result = run_check(final, before.check)
    evidence.update(final_source=final.revision, final=asdict(result))
    if result.outcome != 'passed':
        return {**evidence, 'reason': 'final_' + result.outcome}

    replay = [run_check(before.source, before.check) for _ in range(2)]
    evidence.update(replay_source=before.source.revision, replay=[asdict(result) for result in replay])
    outcomes = {(result.outcome, result.signature) for result in replay}
    if len(outcomes) != 1:
        return {**evidence, 'reason': 'replay_unstable'}
    outcome, signature = outcomes.pop()
    if outcome != 'assertion_failed':
        return {**evidence, 'reason': 'replay_' + outcome}
    if signature != before.result.signature:
        return {**evidence, 'reason': 'replay_signature_mismatch'}

    try:
        if read_file(check) != before.check:
            return {**evidence, 'reason': 'check_changed'}
        if take_snapshot(source).revision != final.revision:
            return {**evidence, 'reason': 'source_changed'}
    except (OSError, ValueError):
        return {**evidence, 'reason': 'input_unavailable'}
    return {**evidence, 'status': 'Verified', 'reason': 'baseline_failure_replayed'}
