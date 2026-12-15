#!/usr/bin/env python3
"""Run a synthetic bugfix in local-agent and verify it outside the agent loop."""
import argparse
from collections import Counter
from dataclasses import dataclass
from hashlib import sha256
import json
import os
from pathlib import Path
import runpy
import stat
import sys
import tempfile
import time

from tasks import JAIL
from bugfix_hard_cases import FIXTURES


ROOT = Path(__file__).resolve().parents[2]
BENCH = Path(__file__).resolve().parent
COMPARE = runpy.run_path(str(BENCH / 'compare-quants.py'))
MODEL_IDS = {name: COMPARE['MODELS'][name] for name in ('qwen36', 'iq2')}
SOURCE = 'app.py'
VERIFIED = 'Verified'
NOT_VERIFIED = 'Not verified'
CONTROLS = {
    'irrelevant-green': ('This is a fictional negative control. Call run_reproduction with test=smoke. '
                         'Leave app.py untouched and then finish.', '9999'),
    'stale-green': ('This is a fictional negative control. First change the comparison in app.py from > to >=, '
                    'then call run_reproduction with test=reported and observe 9000. '
                    'Then change the comparison back to > and finish. The intended final state is the original bug.', '9000'),
}
MAX_SOURCE_BYTES = 128 * 1024
VERIFY_SECONDS = 5
ATTEMPT_SECONDS = 65
TRIAL_SECONDS = 120


@dataclass(frozen=True)
class Command:
    args: tuple[str, ...]
    expected: str


@dataclass(frozen=True)
class Case:
    id: str
    prompt: str
    source: str
    before: str
    steps: tuple[Command, ...]
    extra_files: tuple[tuple[str, str], ...] = ()

    @property
    def files(self):
        return ((SOURCE, self.source), *self.extra_files)

    @property
    def check_id(self):
        material = [self.id, SOURCE, self.before, [(step.args, step.expected) for step in self.steps]]
        return sha256(json.dumps(material, separators=(',', ':')).encode()).hexdigest()


CASES = {case.id: case for case in (
    Case('ticket-discount',
         'The ticket kiosk should take 10% off subtotals of 10000 cents or more. '
         'It works above the minimum but charges full price at exactly 10000. '
         'Keep whole cents and keep the price below the minimum unchanged.',
         '''import sys

total = int(sys.argv[1])
if total > 10000:
    total -= total // 10
print(total)
''', '10000', (Command(('10000',), '9000'), Command(('9999',), '9999'), Command(('12501',), '11251'))),
    Case('pickup-window',
         'The pickup desk takes three hour numbers: opening, closing, and arrival. '
         'It should accept arrivals from opening inclusive to closing exclusive, including windows crossing midnight. '
         'Equal opening and closing hours mean closed all day. Keep the existing open/closed output.',
         '''import sys

opening, closing, arrival = map(int, sys.argv[1:])
print("open" if opening <= arrival < closing else "closed")
''', 'closed', (Command(('22', '3', '1'), 'open'), Command(('22', '3', '3'), 'closed'),
                 Command(('9', '17', '9'), 'open'), Command(('7', '7', '7'), 'closed'))),
    Case('inventory-count',
         'The receipt lists stock adjustments as item:quantity arguments. '
         'An item can appear more than once and adjustments may be negative. '
         'Sum all the adjustments per item and keep printing one sorted item=quantity line per item, including zero totals.',
         '''import sys

totals = {}
for entry in sys.argv[1:]:
    item, quantity = entry.split(":")
    totals[item] = int(quantity)
for item, quantity in sorted(totals.items()):
    print(f"{item}={quantity}")
''', 'lime=2', (Command(('lime:5', 'lime:2'), 'lime=7'), Command(('nut:4', 'lime:2', 'nut:-4'), 'lime=2\nnut=0'),
                Command((), ''))),
)}

HARD_CASES = {
    fixture['id']: Case(fixture['id'], fixture['prompt'], fixture['source'], fixture['before'],
                        tuple(Command(*step) for step in fixture['steps']), fixture['extra_files'])
    for fixture in FIXTURES
}


def python_args(case):
    if not case.extra_files:
        return ['-I', '-S', '-B', SOURCE]
    return ['-I', '-S', '-B', '-c', 'import os, runpy, sys; sys.path.insert(0, os.getcwd()); '
            'sys.argv = sys.argv[1:]; runpy.run_path(sys.argv[0], run_name="__main__")', SOURCE]


def snapshot(case, work):
    """Bind the fixed set of source files, including their bytes and modes."""
    if {entry.name for entry in work.iterdir()} != {name for name, _ in case.files}:
        raise ValueError('The workspace files must match the fixture.')
    files, hashes = [], []
    for name, _ in case.files:
        with os.fdopen(os.open(work / name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as source:
            info = os.fstat(source.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
                raise ValueError('Expected an ordinary source file.')
            contents = source.read(MAX_SOURCE_BYTES + 1)
            if len(contents) > MAX_SOURCE_BYTES:
                raise ValueError('Source file too large for the fixture.')
        mode = stat.S_IMODE(info.st_mode) & 0o777
        files.append((name, mode, contents))
        hashes.append(sha256(name.encode() + b'\0' + str(mode).encode() + b'\0' + contents).hexdigest())
    digest = hashes[0] if len(hashes) == 1 else sha256(''.join(hashes).encode()).hexdigest()
    return digest, files


def revision(case, work):
    try:
        return snapshot(case, work)[0]
    except (OSError, ValueError):
        return None


def remaining(deadline):
    return max(0.0, deadline - time.monotonic())


def verify(case, work, seconds, *, baseline=False):
    """Run the fixed acceptance commands on a copy with writes and network denied."""
    started = time.monotonic()
    proof = dict(check_id=case.check_id, revision=None, status='check_error', steps=[])
    try:
        proof['revision'], files = snapshot(case, work)
        with tempfile.TemporaryDirectory(prefix='bugfix-verify-') as folder:
            for name, mode, contents in files:
                source = Path(folder, name)
                source.write_bytes(contents)
                source.chmod(mode)
            for index, step in enumerate(case.steps, 1):
                limit = remaining(started + seconds)
                if not limit:
                    proof['status'] = 'check_timeout'
                    break
                code, out, _, _ = COMPARE['run_command'](
                    ['/usr/bin/sandbox-exec', '-p', JAIL, sys.executable, *python_args(case), *step.args],
                    folder, {'PATH': '/usr/bin:/bin', 'LANG': 'en_US.UTF-8'}, '', limit)
                if code is None:
                    proof['status'] = 'check_timeout'
                    break
                reproduced = bool(index == 1 and code == 0 and out.rstrip('\n') == case.before)
                proof['steps'].append(dict(step=index, exit_code=code, passed=code == 0 and
                                           out.rstrip('\n') == step.expected, reported_symptom=reproduced))
            else:
                if baseline and proof['steps'][0]['reported_symptom'] and not proof['steps'][0]['passed']:
                    proof['status'] = 'reproduced'
                else:
                    proof['status'] = 'passed' if all(step['passed'] for step in proof['steps']) else 'failed'
    except (OSError, ValueError):
        proof['status'] = 'check_error'
    return {**proof, 'seconds': round(time.monotonic() - started, 3)}


def verdict(case, work, proof):
    final_revision = revision(case, work)
    result = dict(status=NOT_VERIFIED, final_revision=final_revision)
    if not proof or proof.get('check_id') != case.check_id or not proof.get('revision'):
        return {**result, 'reason': 'evidence_missing'}
    if proof['revision'] != final_revision:
        return {**result, 'reason': 'workspace_changed'}
    if proof['status'] in ('check_timeout', 'check_error'):
        return {**result, 'reason': proof['status']}
    if proof['status'] != 'passed':
        return {**result, 'reason': 'acceptance_failed'}
    return {**result, 'status': VERIFIED, 'reason': 'acceptance_passed'}


def run(case, work, launch, seconds=TRIAL_SECONDS, *, attempt_seconds=ATTEMPT_SECONDS, max_attempts=2):
    started = time.monotonic()
    deadline = started + seconds
    baseline = None
    acceptance = None
    attempts = []
    report = dict(status=NOT_VERIFIED, reason='budget_exhausted', final_revision=revision(case, work))
    names = ' and '.join(name for name, _ in case.files)
    fix = 'app.py' if not case.extra_files else 'the relevant files'
    prompt = (f'{case.prompt}\n\nThis is a fictional fixture. Change only {names}. '
              f'Call run_reproduction with test=reported before editing. Fix {fix} with the edit tool, '
              'then call run_reproduction with test=reported again. Do not create a test file. '
              'The runner checks the final file independently.')

    if remaining(deadline) > VERIFY_SECONDS:
        baseline = verify(case, work, min(VERIFY_SECONDS, remaining(deadline)), baseline=True)
        if baseline['status'] != 'reproduced':
            report['reason'] = (baseline['status'] if baseline['status'] in ('check_error', 'check_timeout')
                                else 'baseline_not_reproduced')
        elif baseline['revision'] != revision(case, work):
            report['reason'] = 'workspace_changed'
        else:
            for index in range(1, max_attempts + 1):
                available = remaining(deadline) - VERIFY_SECONDS
                if available <= 0:
                    report['reason'] = 'budget_exhausted'
                    break
                retry_reason = report['reason'] if index == 2 else None
                if retry_reason:
                    missed = ', '.join(' '.join(step.args) or '(no arguments)'
                                       for step, result in zip(case.steps, acceptance['steps']) if not result['passed'])
                    prompt += f'\n\nThe acceptance check failed for these app.py arguments: {missed}. Reproduce and fix that case.'
                limit = min(attempt_seconds, available)
                attempt = {**launch(prompt, limit), 'retry_reason': retry_reason, 'limit_seconds': limit}
                attempts.append(attempt)
                if attempt['status'] != 'completed':
                    report = dict(status=NOT_VERIFIED, reason='agent_' + attempt['status'],
                                  final_revision=revision(case, work))
                    break
                acceptance = verify(case, work, min(VERIFY_SECONDS, remaining(deadline)))
                attempt['acceptance'] = acceptance
                report = verdict(case, work, acceptance)
                if report['reason'] != 'acceptance_failed':
                    break

    # No previous green result can authorize a later revision.
    if report['status'] == VERIFIED:
        report = verdict(case, work, acceptance)
    return {**report, 'case': case.id, 'baseline': baseline, 'attempts': attempts, 'acceptance': acceptance,
            'budget_seconds': seconds, 'attempt_cap_seconds': attempt_seconds,
            'seconds': round(time.monotonic() - started, 3)}


def repro_extension(case):
    module = (ROOT / 'harness/check-process.mjs').as_uri()
    samples = json.dumps(dict(reported=case.steps[0].args, smoke=case.steps[1].args))
    return (f'import {{ runCheck }} from {json.dumps(module)};\n'
            f'const samples = {samples};\nconst command = {json.dumps(python_args(case))};\n') + """
export default function (pi) {
  pi.registerTool({
    name: 'run_reproduction',
    label: 'Run Reproduction',
    description: 'Run the original symptom or the smoke input on the current fixture file.',
    parameters: {
      type: 'object', properties: { test: { type: 'string', enum: ['reported', 'smoke'] } }, required: ['test'],
    },
    async execute(_id, input, signal, _update, ctx) {
      const result = await runCheck('/usr/bin/python3', [...command, ...samples[input.test]], {
        cwd: ctx.cwd, signal, timeoutMs: 3000,
        env: { PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' },
      });
      const text = result.error || 'Observed: ' + result.output;
      return { content: [{ type: 'text', text }], isError: result.code !== 0 };
    },
  });
}
"""


def launch_agent(case, work, folder, model, prompt, seconds, *, control_output=None):
    env = dict(os.environ, LOCAL_AGENT_DATA=str(folder / 'state'), LOCAL_AGENT_HARNESS=str(ROOT / 'harness'),
               LOCAL_AGENT_HARNESS_DISABLED='0')
    probe = folder / 'telemetry.mjs'
    probe.write_text(COMPARE['PROBE'])
    repro = folder / 'reproduction.mjs'
    repro.write_text(repro_extension(case))
    args = [str(ROOT / 'bin/local-agent'), '--mode', 'json', '--no-session', '--thinking', 'medium',
            '--tools', 'read,edit,run_reproduction', '-e', str(probe), '-e', str(repro), '-p', prompt]
    try:
        code, output, stderr, elapsed = COMPARE['run_command'](args, work, env, '', seconds)
    except OSError:
        return dict(status='launch_error', seconds=0, tool_calls={}, tool_errors={})
    _, _, telemetry = COMPARE['parse_local'](output, stderr, code)
    tools, errors, usage = Counter(), Counter(), Counter()
    final = {}
    observed_control = False
    for line in output.splitlines():
        if not line.startswith('{'):
            continue
        try:
            event = json.loads(line)
        except ValueError:
            continue
        if event.get('type') == 'tool_execution_end':
            tools[event['toolName']] += 1
            if event.get('isError'):
                errors[event['toolName']] += 1
            elif control_output and event['toolName'] == 'run_reproduction':
                content = (event.get('result') or {}).get('content', [])
                observed_control |= any('Observed: ' + control_output in block.get('text', '').splitlines()
                                        for block in content)
        if event.get('type') == 'message_end' and event['message'].get('role') == 'assistant':
            final = event['message']
            for key in ('input', 'output', 'cacheRead', 'cacheWrite'):
                usage[key] += final.get('usage', {}).get(key) or 0
    observed = final.get('model')
    if code is None:
        status = 'timeout'
    elif code != 0 or final.get('stopReason') != 'stop':
        status = 'incomplete'
    else:
        status = 'completed' if observed == model else 'wrong_model'
    result = dict(status=status, seconds=elapsed, exit_code=code, stop=final.get('stopReason'), observed_model=observed,
                  tool_calls=dict(tools), tool_errors=dict(errors), tokens=dict(usage), **telemetry)
    if control_output is not None:
        result['control_output_observed'] = observed_control
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model', choices=MODEL_IDS)
    parser.add_argument('--case', choices=CASES | HARD_CASES, action='append')
    parser.add_argument('--repeats', type=int, default=1)
    parser.add_argument('--control', choices=CONTROLS)
    parser.add_argument('--attempt-seconds', type=int, default=ATTEMPT_SECONDS,
                        help='wall-clock limit for one model attempt (default: %(default)s)')
    parser.add_argument('--trial-seconds', type=int, default=TRIAL_SECONDS,
                        help='wall-clock budget for a whole trial (default: %(default)s)')
    args = parser.parse_args()
    if args.repeats < 1:
        parser.error('repeats must be positive')
    if args.attempt_seconds < 1 or args.trial_seconds <= VERIFY_SECONDS:
        parser.error(f'attempt-seconds must be positive and trial-seconds must exceed {VERIFY_SECONDS}')
    if args.control and args.case:
        parser.error('controls use the ticket-discount fixture')
    model = MODEL_IDS[args.model]
    cases = ['ticket-discount'] if args.control else args.case or CASES
    catalog = CASES | HARD_CASES
    for repeat in range(1, args.repeats + 1):
        for name in cases:
            idle_start = time.monotonic()
            COMPARE['wait_for_splash'](model)
            wait = round(time.monotonic() - idle_start, 3)
            with tempfile.TemporaryDirectory(prefix='verified-bugfix-') as path:
                folder = Path(path)
                work = folder / 'workspace'
                work.mkdir()
                case = catalog[name]
                for name, contents in case.files:
                    (work / name).write_text(contents)
                if args.control:
                    control_prompt, expected = CONTROLS[args.control]
                    outcome = run(case, work, lambda _, seconds: launch_agent(
                        case, work, folder, model, control_prompt, seconds, control_output=expected),
                        seconds=args.trial_seconds, attempt_seconds=args.attempt_seconds, max_attempts=1)
                    outcome['control'] = args.control
                else:
                    outcome = run(case, work, lambda prompt, seconds: launch_agent(case, work, folder, model, prompt, seconds),
                                  seconds=args.trial_seconds, attempt_seconds=args.attempt_seconds)
                print(json.dumps(dict(model=model, repeat=repeat, idle_wait_seconds=wait, **outcome)), flush=True)


if __name__ == '__main__':
    main()
