#!/usr/bin/env python3
"""Compare quantized models in local-agent using synthetic fixtures and host-side graders."""
import argparse
import itertools
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import tempfile
import time
from urllib.error import URLError

from holdout_tasks import T as SMALL_HOLDOUT
from medium_tasks import T as MEDIUM
from tasks import T as SMALL, setup

ROOT = Path(__file__).resolve().parents[2]
BENCH = Path(__file__).parent
MODELS = {
    'iq2': 'unsloth/Qwen4-35B-A3B-GGUF:UD-IQ2_M',
    'q4': 'unsloth/Qwen4-35B-A3B-GGUF:UD-Q4_K_M',
    'qwen36': 'unsloth/Qwen3.6-35B-A3B-GGUF:UD-Q2_K_XL',
}
SUITES = {'small': SMALL + SMALL_HOLDOUT, 'medium': MEDIUM}
ROUNDS = {'small': 1, 'medium': 3}
PROBE = '''export default function (pi) {
  pi.on('before_provider_request', ({ payload }) => {
    const { max_tokens, max_completion_tokens, reasoning_effort } = payload;
    console.error('QUANT-TELEMETRY ' + JSON.stringify({
      limit: max_completion_tokens ?? max_tokens ?? null,
      effort: reasoning_effort ?? null,
    }));
  });
}
'''


def validate():
    for name, tasks in SUITES.items():
        for task in tasks:
            with tempfile.TemporaryDirectory(prefix='.benchmark-', dir=BENCH) as folder:
                setup(task, folder)
                assert not task['check'](folder, '')[0], task['id']
                answer = task['ref'](folder)
                ok, reason = task['check'](folder, answer if isinstance(answer, str) else '')
                assert ok, (task['id'], reason)
        print(f'{name}: {len(tasks)}/{len(tasks)} graders passed the empty and reference controls')
    message = {'type': 'message_end', 'message': {'role': 'assistant', 'stopReason': 'length',
              'usage': {'output': 16384}, 'content': []}}
    _, error, telemetry = parse_local(json.dumps(message), 'QUANT-TELEMETRY {"limit":16384,"effort":"medium"}', 0)
    assert not error and telemetry['truncations'] == [{'response': 1, 'output_token': 16384}]
    assert telemetry['requests'] == [{'limit': 16384, 'effort': 'medium'}]
    print('Telemetry records reasoning effort, output cap, and length stops')


def wait_for_splash(model):
    from urllib.request import build_opener, ProxyHandler

    http = build_opener(ProxyHandler({}))
    for _ in range(120):
        try:
            with http.open('http://127.0.0.1:8000/status', timeout=4) as response:
                status = json.load(response)
        except (OSError, URLError):
            time.sleep(2)
            continue
        if status.get('ready') and status.get('active_requests') == []:
            with http.open('http://127.0.0.1:8000/v1/models', timeout=4) as response:
                active = json.load(response)['data'][0]['id']
            if active != model:
                raise RuntimeError(f'Splash loaded {active}. Expected {model}.')
            return
        time.sleep(2)
    raise RuntimeError('Splash is busy or unavailable')


def run_command(cmd, work, env, prompt, timeout):
    start = time.monotonic()
    with subprocess.Popen(cmd, cwd=work, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, start_new_session=True, text=True) as process:
        try:
            out, err = process.communicate(prompt, timeout=timeout)
            return process.returncode, out, err, round(time.monotonic() - start, 2)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            out, err = process.communicate()
            return None, out, err, round(time.monotonic() - start, 2)


def model_local(model, harness, folder, work, prompt, condition=None):
    wait_for_splash(model)
    env = dict(os.environ, LOCAL_AGENT_HARNESS=str(harness), LOCAL_AGENT_DATA=str(folder / 'data'))
    cmd = [str(ROOT / 'bin/local-agent'), '-e', str(harness / 'quant-telemetry.mjs'),
           '--mode', 'json', '--no-session']
    if condition:
        env['LOCAL_AGENT_HARNESS_DISABLED'] = '1' if condition == 'bare' else '0'
        cmd += ['--thinking', 'medium']
    code, out, err, dt = run_command(cmd + ['-p', prompt], work, env, '', 180 if condition else 2100)
    answer, error, telemetry = parse_local(out, err, code)
    return answer, dt, error, telemetry


def parse_local(out, err, code):
    prefix = 'QUANT-TELEMETRY '
    telemetry = {'requests': [json.loads(line[len(prefix):]) for line in err.splitlines()
                             if line.startswith(prefix)], 'truncations': []}
    answer, responses, error = '', 0, ''
    for line in out.splitlines():
        if not line.startswith('{'):
            continue
        try:
            event = json.loads(line)
        except ValueError:
            continue
        message = event.get('message') or {}
        if event.get('type') != 'message_end' or message.get('role') != 'assistant':
            continue
        responses += 1
        stop = message.get('stopReason')
        if stop == 'error':
            error = str(message.get('errorMessage', 'Splash error'))[:225]
        if stop == 'length':
            telemetry['truncations'].append({'response': responses, 'output_token': (message.get('usage') or {}).get('output')})
        for block in message.get('content', []):
            if block.get('type') == 'text':
                answer = block['text']
    if code is None:
        error = 'timeout'
    elif code:
        error = error or f'launcher exit {code}'
    elif not responses:
        error = 'no model response'
    return answer, error, telemetry


def task_prompt(task, local):
    prompt = ('This task is synthetic. Use the provided workspace and installed tools. '
              'Use the web only when the task asks for it. Do not install packages.\n\n' + task['prompt'])
    if local:
        prompt += ('\n\nThe initial workspace contents follow. '
                   'The grader checks edge cases after the run. Run project tests '
                   'when the task asks for them. Save the requested output and summarize briefly.\n'
                   + json.dumps(task['files'], ensure_ascii=False, indent=2))
    return prompt


def compare_harness(mode, round_number):
    model = MODELS[mode]
    results = ROOT / 'results/coding' / f'harness-ab-{mode}.jsonl'
    history = [json.loads(line) for line in results.read_text().splitlines()] if results.exists() else []
    completed = {(r['round'], r['task'], r['condition']) for r in history}
    if len(completed) != len(history) or any(r['model'] != model or r['protocol'] != 1 for r in history):
        raise RuntimeError('Run history differs from the current model or protocol.')
    with tempfile.TemporaryDirectory(prefix='.benchmark-', dir=BENCH) as temp:
        folder = Path(temp)
        harness = shutil.copytree(ROOT / 'harness', folder / 'harness',
                                  ignore=shutil.ignore_patterns('.rust-toolchain'))
        (harness / 'quant-telemetry.mjs').write_text(PROBE)
        for index, task in enumerate(SUITES['small']):
            order = ('bare', 'harness') if (round_number + index) % 2 else ('harness', 'bare')
            for position, condition in enumerate(order, start=1):
                key = (round_number, task['id'], condition)
                if key in completed:
                    continue
                with tempfile.TemporaryDirectory(prefix='case-', dir=folder) as tmp_case:
                    case = Path(tmp_case)
                    work = case / 'work'
                    setup(task, work)
                    answer, elapsed, error, telemetry = model_local(
                        model, harness, case, work, task_prompt(task, local=True), condition)
                    if error and error != 'timeout':
                        raise RuntimeError(f'Infrastructure error at {task["id"]} ({condition}): {error}')
                    status = 'timeout' if error else 'graded'
                    try:
                        ok = not error and task['check'](work, answer)[0]
                    except subprocess.TimeoutExpired:
                        ok, status = False, 'grader-timeout'
                    record = dict(protocol=1, model=model, round=round_number, task=task['id'],
                                  condition=condition, position=position, ok=ok, status=status,
                                  seconds=elapsed, **telemetry)
                line = json.dumps(record)
                with results.open('a') as stream:
                    print(line, file=stream)
                print(line, flush=True)
    return 0


def haiku(work, prompt):
    env = dict(os.environ, CLAUDE_CODE_DISABLE_AUTO_MEMORY='1')
    env.pop('CLAUDECODE', None)
    # Bare mode disables repository instructions. The sandbox permits the synthetic fixture only.

    profile = ('(version 1)(allow default)'
              f'(deny file-read-data (subpath {json.dumps(str(ROOT))}))'
              f'(allow file-read-data (subpath {json.dumps(str(work))}))'
              '(deny file-write*)'
              f'(allow file-write* (subpath {json.dumps(str(work))}) (subpath "/dev") (subpath "/private/var/folders"))')
    cmd = ['/usr/bin/sandbox-exec', '-p', profile, 'claude', '--bare', '-p',
           '--model', 'claude-haiku-5-5', '--effort', 'high', '--setting-sources', '',
           '--strict-mcp-config', '--no-session-persistence', '--output-format', 'json',
           '--permission-mode', 'acceptEdits', '--tools', 'Read,Write,Edit', '--allowedTools', 'Read', 'Write', 'Edit',
           '--system-prompt', 'Implement the synthetic task in the workspace. Read the contract and save the solution. '
           'Access only fixture files in the workspace.']
    code, out, err, dt = run_command(cmd, work, env, prompt, 150)
    if code is None:
        return '', dt, 'timeout CLI'
    try:
        result = json.loads(out)
    except ValueError:
        return '', dt, 'CLI exit ' + str(code) + ': ' + (err.strip().splitlines() or ['output non-JSON'])[-1][:180]
    answer = result.get('result', '')
    if result.get('is_error') or code:
        return '', dt, answer[:200] or f'CLI exit {code}'
    return answer, dt, ''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode', choices=[*MODELS, 'gsq', 'haiku', 'validate'])
    parser.add_argument('--rounds', type=int, choices=range(1, 4), help='Override the suite round count.')
    parser.add_argument('--task', help='Run a single task, for example a pilot.')
    parser.add_argument('--suite', choices=SUITES, help='Select one task suite.')
    parser.add_argument('--model-id', help='Exact Splash model ID for the GSQ variant.')
    parser.add_argument('--harness-round', type=int, choices=range(1, 4),
                        help='Run one paired round of the small-suite harness experiment.')
    args = parser.parse_args()
    if args.harness_round:
        if args.mode not in ('qwen36', 'iq2') or any((args.rounds, args.task, args.suite, args.model_id)):
            parser.error('--harness-round takes only the qwen36 or iq2 model.')
        return compare_harness(args.mode, args.harness_round)
    if args.mode == 'qwen36':
        parser.error('qwen36 requires --harness-round.')
    if args.mode == 'validate':
        validate()
        return 0
    if args.mode == 'haiku' and not args.task:
        parser.error('Select one synthetic task for Haiku calibration.')
    if args.mode == 'gsq':
        if not args.model_id or not all(part in args.model_id.lower() for part in ('qwen4', 'iq3_xxs')):
            parser.error('Pass the Qwen4 IQ3_XXS model ID registered in Splash.')
        model = args.model_id
    else:
        if args.model_id:
            parser.error('Only GSQ accepts --model-id.')
        model = MODELS.get(args.mode, 'claude-haiku-5-5')
    results = ROOT / 'runs/quantization' / f'qwen4-{args.mode}.jsonl'
    results.parent.mkdir(parents=True, exist_ok=True)
    history = [json.loads(line) for line in results.read_text().splitlines()] if results.exists() else []
    if any(r['model'] != model for r in history):
        parser.error('The model ID differs from the run history.')
    completed = {(r['suite'], r['round'], r['task']) for r in history if r['ok'] is not None}
    tasks = [(name, task) for name, suite_tasks in SUITES.items() if args.suite in (None, name)
              for task in suite_tasks if args.task in (None, task['id'])]
    if not tasks:
        parser.error('Unknown task ID.')
    with tempfile.TemporaryDirectory(prefix='.benchmark-', dir=BENCH) as tmp:
        folder = Path(tmp)
        harness = folder / 'harness'
        if args.mode != 'haiku':
            shutil.copytree(ROOT / 'harness', harness, ignore=shutil.ignore_patterns('.rust-toolchain'))
            settings = harness / 'settings.json'
            config = json.loads(settings.read_text())
            config['mcp'] = {}
            settings.write_text(json.dumps(config))
            (harness / 'quant-telemetry.mjs').write_text(PROBE)
        for round, (suite, task) in itertools.product(range(1, (args.rounds or max(ROUNDS.values())) + 1), tasks):
            if round > (args.rounds or ROUNDS[suite]):
                continue
            key = (suite, round, task['id'])
            if key in completed:
                continue
            with tempfile.TemporaryDirectory(prefix='case-', dir=folder) as tmp_case:
                case = Path(tmp_case)
                work = case / 'work'
                setup(task, work)
                prompt = task_prompt(task, local=args.mode != 'haiku')
                if args.mode == 'haiku':
                    answer, dt, error = haiku(work, prompt)
                    telemetry = {}
                else:
                    answer, dt, error, telemetry = model_local(model, harness, case, work, prompt)
                ok, detail = (None, error) if error else task['check'](work, answer)
                r = dict(model=model, suite=suite, round=round, task=task['id'], ok=ok, seconds=dt,
                         status='error' if error else 'graded', **telemetry)
                # Save only the technical status from Haiku.
                if error and args.mode == 'haiku':
                    r['reason'] = detail
                with results.open('a') as f:
                    print(json.dumps(r, ensure_ascii=False), file=f)
                print(json.dumps(r, ensure_ascii=False), flush=True)
                if error and error != 'timeout':
                    return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
