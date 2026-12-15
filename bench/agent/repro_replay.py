"""Test whether a frozen Python reproduction depends on the patch in synthetic fixtures."""
import ast
from dataclasses import asdict, dataclass
from difflib import SequenceMatcher
from hashlib import sha256
from io import BytesIO, StringIO
import json
import os
from pathlib import Path
import runpy
import stat
import sys
import tempfile
import tokenize

from tasks import JAIL


HERE = Path(__file__).resolve().parent
run_command = runpy.run_path(str(HERE / 'compare-quants.py'))['run_command']
MAX_FILE_BYTES = 128 * 1024
MAX_SOURCE_FILES = 32
MAX_DIFF_LINES = 2000
CHECK_SECONDS = 5

WORKER = r"""
import ast
from contextlib import redirect_stderr, redirect_stdout
from hashlib import sha256
import json
from pathlib import Path
import sys
import traceback

class DiscardOutput:
    def write(self, text):
        return len(text)

    def flush(self):
        pass

request = json.load(sys.stdin)
test_file = str(Path(request["test_file"]).resolve())
symptom = request["symptom"]
sys.path.insert(0, str(Path.cwd()))
report = {"outcome": "check_error"}
discard = DiscardOutput()
watched = {str(Path.cwd() / name): (name, set(lines)) for name, lines in request["trace_lines"].items()}
executed = set()
comparison = None
subprocess_seen = False

def operand_supported(value):
    return (type(value) in (bool, type(None)) or
            (type(value) is int and value.bit_length() <= 128) or
            (type(value) is str and len(value) <= 512))

def compare(left, right, line):
    global comparison
    comparison = None
    equal = bool(left == right)
    if not equal and operand_supported(left) and operand_supported(right):
        comparison = (line, [left, right])
    return equal

def clear(value):
    global comparison
    comparison = None
    return value

class CaptureAssertions(ast.NodeTransformer):
    def visit_Assert(self, node):
        test = node.test
        if isinstance(test, ast.Compare) and len(test.ops) == 1 and isinstance(test.ops[0], ast.Eq):
            args = [test.left, test.comparators[0], ast.Constant(node.lineno)]
            name = "_replay_compare"
        else:
            args = [test]
            name = "_replay_clear"
        return ast.copy_location(ast.Assert(ast.Call(ast.Name(name, ast.Load()), args, []), None), node)

def audit(event, _):
    global subprocess_seen
    if event in ("subprocess.Popen", "os.fork", "os.posix_spawn", "os.exec", "os.system"):
        subprocess_seen = True

sys.addaudithook(audit)

def trace(frame, event, _):
    target = watched.get(frame.f_code.co_filename)
    if target is None:
        return None
    name, lines = target
    if event == "line" and frame.f_lineno in lines:
        executed.add((name, frame.f_lineno))
    return trace

if watched:
    sys.settrace(trace)
with redirect_stdout(discard), redirect_stderr(discard):
    try:
        tree = ast.parse(Path(test_file).read_bytes(), filename=test_file)
        instrumented = ast.fix_missing_locations(CaptureAssertions().visit(tree))
        namespace = {"__name__": "_replay_check", "__file__": test_file,
                     "_replay_compare": compare, "_replay_clear": clear}
        exec(compile(instrumented, test_file, "exec", optimize=0), namespace)
        check = namespace["check"]
    except Exception:
        pass
    else:
        try:
            comparison = None
            completed = check()
        except AssertionError as error:
            frame = traceback.extract_tb(error.__traceback__)[-1]
            if frame.filename == test_file:
                report = {"outcome": "assertion_unsupported"}
                if comparison and comparison[0] == frame.lineno:
                    _, operands = comparison
                    fields = [frame.name, frame.lineno, "==", operands]
                    signature = sha256(json.dumps(fields, separators=(",", ":")).encode()).hexdigest()
                    report = {"outcome": "assertion_failed", "signature": signature,
                              "symptom_matched": json.dumps(operands) == json.dumps(symptom)}
        except Exception:
            pass
        else:
            if completed is None:
                report = {"outcome": "passed"}
sys.settrace(None)
report["executed_changes"] = sorted(executed)
report["subprocess_seen"] = subprocess_seen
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
    symptom_matched: bool = False
    executed_changes: tuple[tuple[str, int], ...] = ()
    subprocess_seen: bool = False


@dataclass(frozen=True)
class Comparison:
    observed: int | str | bool | None
    expected: int | str | bool | None

    def __post_init__(self):
        for value in (self.observed, self.expected):
            if not (type(value) in (bool, type(None)) or
                    (type(value) is int and value.bit_length() <= 128) or
                    (type(value) is str and len(value) <= 512)):
                raise ValueError('Expected a bounded scalar operand.')


@dataclass(frozen=True)
class Baseline:
    source: SourceSnapshot | None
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


def code_lines(contents):
    """Return line numbers and significant Python tokens for a small source file."""
    encoding, _ = tokenize.detect_encoding(BytesIO(contents).readline)
    text = contents.decode(encoding).replace('\r\n', '\n').replace('\r', '\n')
    source_lines = text.split('\n')
    if len(source_lines) > MAX_DIFF_LINES:
        raise ValueError('Source file exceeds the tracing line limit.')
    docstrings = []
    for node in ast.walk(ast.parse(text)):
        if not isinstance(node, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)) or not node.body:
            continue
        first = node.body[0]
        if isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str):
            docstrings.append(((first.lineno, first.col_offset), (first.end_lineno, first.end_col_offset)))

    def ast_position(position):
        line, column = position
        # AST columns are UTF-8 byte offsets. Token columns count characters.
        return line, len(source_lines[line - 1][:column].encode('utf-8'))

    significant = {}
    depth = 0
    docstring_line = None
    for token in tokenize.generate_tokens(StringIO(text).readline):
        if token.type == tokenize.INDENT:
            depth += 1
        elif token.type == tokenize.DEDENT:
            depth -= 1
        elif token.type not in (tokenize.NL, tokenize.NEWLINE, tokenize.COMMENT, tokenize.ENDMARKER):
            line = token.start[0]
            start, end = ast_position(token.start), ast_position(token.end)
            if any(begin <= start and end <= finish for begin, finish in docstrings):
                docstring_line = token.end[0]
            elif token.string == ';' and docstring_line == line:
                docstring_line = None
            else:
                significant.setdefault(line, []).append((depth, token.type, token.string))
    return [(line, tuple(tokens)) for line, tokens in significant.items()]


def changed_lines(before, after):
    old = dict(before.files)
    changed = {}
    for name, contents in after.files:
        previous = old.get(name, b'')
        if previous == contents:
            continue
        old_lines = code_lines(previous)
        new_lines = code_lines(contents)
        comparison = SequenceMatcher(None, [tokens for _, tokens in old_lines],
                                     [tokens for _, tokens in new_lines], autojunk=False)
        lines = [line for tag, _, _, start, end in comparison.get_opcodes() if tag in ('replace', 'insert')
                 for line, _ in new_lines[start:end]]
        if lines:
            changed[name] = lines
    return changed


def run_check(source, check, *, symptom=None, trace_lines=None):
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
                ['/usr/bin/sandbox-exec', '-p', JAIL, sys.executable, '-I', '-S', '-B', '-c', WORKER],
                work, {'PATH': '/usr/bin:/bin', 'LANG': 'en_US.UTF-8', 'TZ': 'UTC'},
                json.dumps({'test_file': str(test), 'symptom': [symptom.observed, symptom.expected] if symptom else None,
                            'trace_lines': trace_lines or {}}),
                CHECK_SECONDS)
        if code is None:
            return CheckResult('timeout', seconds)
        if code == 0:
            result = json.loads(stdout)
            return CheckResult(result['outcome'], seconds, result.get('signature'),
                               result.get('symptom_matched', False),
                               tuple((name, line) for name, line in result['executed_changes']),
                               result['subprocess_seen'])
    except (OSError, ValueError, KeyError, TypeError):
        pass
    return CheckResult('check_error', seconds)


def record_baseline(source, check, *, symptom):
    """Freeze source and check bytes and observe the initial result before editing."""
    if check.parent.resolve() == source.resolve():
        raise ValueError('Keep the reproduction outside the source folder.')
    if not isinstance(symptom, Comparison):
        raise ValueError('Supply the expected comparison operands from the task report.')
    frozen_check = read_file(check)
    try:
        initial = take_snapshot(source)
    except (OSError, ValueError):
        return Baseline(None, frozen_check, CheckResult('input_unavailable', 0))
    return Baseline(initial, frozen_check, run_check(initial, frozen_check, symptom=symptom))


def verify_replay(before, source, check):
    """Check the final source, then repeat against the frozen pre-edit source."""
    evidence = {
        'status': 'Not verified',
        'check_hash': sha256(before.check).hexdigest(),
        'baseline_source': before.source.revision if before.source else None,
        'baseline': asdict(before.result),
        'final_source': None,
        'final': None,
        'changed_line_count': None,
        'replay_source': None,
        'replay': [],
    }
    if before.result.outcome != 'assertion_failed':
        if before.result.outcome == 'passed':
            return {**evidence, 'reason': 'baseline_check_passed'}
        return {**evidence, 'status': 'Unchecked', 'reason': 'baseline_' + before.result.outcome}
    if not before.result.symptom_matched:
        return {**evidence, 'reason': 'baseline_symptom_mismatch'}
    try:
        if read_file(check) != before.check:
            return {**evidence, 'reason': 'check_changed'}
        final = take_snapshot(source)
    except (OSError, ValueError):
        return {**evidence, 'status': 'Unchecked', 'reason': 'input_unavailable'}

    evidence['final_source'] = final.revision
    try:
        lines = changed_lines(before.source, final)
    except (SyntaxError, ValueError, tokenize.TokenError):
        return {**evidence, 'status': 'Unchecked', 'reason': 'execution_unavailable'}
    evidence['changed_line_count'] = sum(map(len, lines.values()))
    if not lines:
        return {**evidence, 'status': 'Unchecked', 'reason': 'no_executable_change'}

    result = run_check(final, before.check, trace_lines=lines)
    evidence['final'] = asdict(result)
    if result.outcome != 'passed':
        status = 'Not verified' if result.outcome == 'assertion_failed' else 'Unchecked'
        return {**evidence, 'status': status, 'reason': 'final_' + result.outcome}
    if result.subprocess_seen and not result.executed_changes:
        return {**evidence, 'status': 'Unchecked', 'reason': 'subprocess_execution'}
    if not any(line in lines.get(name, ()) for name, line in result.executed_changes):
        return {**evidence, 'reason': 'changed_line_not_observed'}

    replay = [run_check(before.source, before.check) for _ in range(2)]
    evidence.update(replay_source=before.source.revision, replay=[asdict(result) for result in replay])
    outcomes = {(result.outcome, result.signature) for result in replay}
    if len(outcomes) != 1:
        return {**evidence, 'status': 'Unchecked', 'reason': 'replay_unstable'}
    outcome, signature = outcomes.pop()
    if outcome != 'assertion_failed':
        status = 'Not verified' if outcome == 'passed' else 'Unchecked'
        return {**evidence, 'status': status, 'reason': 'replay_' + outcome}
    if signature != before.result.signature:
        return {**evidence, 'reason': 'replay_signature_mismatch'}

    try:
        if read_file(check) != before.check:
            return {**evidence, 'reason': 'check_changed'}
        if take_snapshot(source).revision != final.revision:
            return {**evidence, 'reason': 'source_changed'}
    except (OSError, ValueError):
        return {**evidence, 'status': 'Unchecked', 'reason': 'input_unavailable'}
    return {**evidence, 'status': 'Verified', 'reason': 'baseline_failure_replayed'}
