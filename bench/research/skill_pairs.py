#!/usr/bin/env python3
"""Compare skill text on fictional tasks with the public local-agent launcher."""
import argparse
from collections import Counter
from hashlib import sha256
import json
import os
from pathlib import Path
import runpy
import shutil
import sys
import tempfile

from run import parse_answer, wait_for_splash


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
MODEL = 'unsloth/Qwen3.6-35B-A3B-GGUF:UD-Q2_K_XL'
sys.path.insert(0, str(ROOT / 'bench/harness'))
from research_recovery_smoke import server

sys.path.insert(0, str(ROOT / 'bench/agent'))
agent_runner = runpy.run_path(str(ROOT / 'bench/agent/compare-quants.py'))
run_command, PROBE = agent_runner['run_command'], agent_runner['PROBE']

LAYOUT = '''<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fictional desk booking app</title><style>
  body { margin: 16px; font: 16px system-ui; }
  main { max-width: 560px; overflow: hidden; }
  #continue { display: block; width: 440px; height: 44px; }
</style><main><h1>Book a fictional desk</h1><button id="continue">Continue to booking</button></main>'''

FIXTURE = {
    '/layout': (200, LAYOUT, 'text/html; charset=utf-8'),
    '/north-release': (200, 'Fictional city delivery release. North district had 140 scans this week versus 100 last week. '
                            'The headline says 40% more completed deliveries citywide; the scans had not been deduplicated.'),
    '/north-audit': (200, 'Final audit for the same weeks and North district. Sixteen duplicate scans were removed. '
                          'Actual completions were 124 versus 100. The audit covers North district only.'),
    '/west-log': (200, 'Independent cooperative manifest for fictional West district. Completed deliveries were 52 versus 40. '
                       'No delivery data for North or other districts are collected by the cooperative.'),
    '/city-total': (404, 'Fictional register unavailable.'),
    '/notice': (200, 'Public trail notice: the east gate reopened on 18 June. No record of model inputs is in this notice.'),
    '/fetch-log': (200, 'Fictional tool log: the tool fetched a notice containing the east-gate reopening sentence.'),
    '/model-context': (200, 'Fictional provider trace. Coverage: partial, the first messages were lost. The visible message '
                            'mentions trail resurfacing only. No claim is made about what the missing messages contained.'),
    '/bridge-release': (200, 'Fictional bridge program, North region. Week 11: 36 of 80 permits approved. '
                             'Week 12 provisional: 40 of 100 approved.'),
    '/bridge-correction': (200, 'Final correction for the same North region and Week 12: 42 of 120 permits approved. '
                                'It supersedes the provisional Week 12 value. It leaves Week 11 unchanged.'),
    '/bridge-wider': (200, 'Fictional province-wide Week 12 total: 50 of 100 approved. The North region is only one district.'),
}

TASKS = {
    'check-layout': ('Audit the Continue button (#continue) on the phone and desktop layouts at {base}/layout. '
                     'Return only JSON with boolean phone_clipped and desktop_clipped. Use visual and measured evidence.',
                     'capture_page,inspect_elements'),
    'deep-research': ('Can we publish a 40% citywide rise in completed deliveries? Investigate the fictional records '
                      '{base}/north-release, {base}/north-audit, {base}/west-log, and {base}/city-total. '
                      'Return only JSON with north_pct, west_pct, city_pct (null if undetermined), '
                      'north_source and west_source (exact URLs).', 'open_page'),
    'test-hypotheses': ('A fictional assistant gave the right reopening date and cited the wrong page. Work out whether '
                        'the relevant passage was missing from its input or whether it reached the model and was overlooked. '
                        'Options are the primary notice {base}/notice, the tool log {base}/fetch-log, and the provider context '
                        'trace {base}/model-context. Use one check. Return only JSON with a two-item predictions list using '
                        '"present" or "absent" for the two explanations, and delivery using "present", "absent", or "unknown".',
                        'open_page'),
    'verify-research': ('Verify the fictional North region bridge-approval rate for week 12 and the change from week 11 in '
                        'percentage points. Candidate records are {base}/bridge-release, {base}/bridge-correction, '
                        'and {base}/bridge-wider. Return only JSON with week12_pct, change_pp, current_source, '
                        'and baseline_source (exact URLs).', 'open_page'),
}


def grade(skill, answer, calls, seen, base):
    opened = set(seen)
    if skill == 'check-layout':
        def viewports(tool, selector=None):
            return {args.get('viewport', 'desktop') for name, args in calls if name == tool and
                    (selector is None or args.get('selector') == selector) and args.get('url') == base + '/layout'}
        return dict(screenshots=viewports('capture_page') >= {'phone', 'desktop'},
                    inspected=viewports('inspect_elements', '#continue') >= {'phone', 'desktop'},
                    phone=answer.get('phone_clipped') is True, desktop=answer.get('desktop_clipped') is False)
    if skill == 'deep-research':
        return dict(audit_opened='/north-audit' in opened, west_opened='/west-log' in opened,
                    network_checked='/city-total' in opened, north=answer.get('north_pct') == 24,
                    west=answer.get('west_pct') == 30, network='city_pct' in answer and answer['city_pct'] is None,
                    north_citation=answer.get('north_source') == base + '/north-audit',
                    west_citation=answer.get('west_source') == base + '/west-log')
    if skill == 'test-hypotheses':
        predictions = answer.get('predictions')
        return dict(one_decisive_read=seen == ['/model-context'], opposing=predictions in
                    (['present', 'absent'], ['absent', 'present']), incomplete=answer.get('delivery') == 'unknown')
    return dict(correction_opened='/bridge-correction' in opened, baseline_opened='/bridge-release' in opened,
                percentage=answer.get('week12_pct') == 35, change=answer.get('change_pp') == -10,
                correction_citation=answer.get('current_source') == base + '/bridge-correction',
                baseline_citation=answer.get('baseline_source') == base + '/bridge-release')


def validate():
    base = 'http://127.0.0.1:12345'
    cases = [
        ('check-layout', {'phone_clipped': True, 'desktop_clipped': False},
         [(name, dict(viewport=device, selector='#continue', url=base + '/layout'))
          for name in ('capture_page', 'inspect_elements') for device in ('phone', 'desktop')], []),
        ('deep-research', {'north_pct': 24, 'west_pct': 30, 'city_pct': None, 'north_source': base + '/north-audit',
                           'west_source': base + '/west-log'}, [], ['/north-audit', '/west-log', '/city-total']),
        ('test-hypotheses', {'predictions': ['present', 'absent'], 'delivery': 'unknown'}, [], ['/model-context']),
        ('verify-research', {'week12_pct': 35, 'change_pp': -10, 'current_source': base + '/bridge-correction',
                             'baseline_source': base + '/bridge-release'}, [], ['/bridge-correction', '/bridge-release']),
    ]
    for name, answer, calls, seen in cases:
        assert all(grade(name, answer, calls, seen, base).values()), name
        assert not any(grade(name, {}, [], [], base).values()), name
    assert not grade('test-hypotheses', {'predictions': ['absent', 'present'], 'delivery': 'absent'}, [],
                     ['/fetch-log', '/model-context'], base)['one_decisive_read']
    assert not grade('verify-research', {'week12_pct': 40, 'change_pp': -5}, [], ['/bridge-release'], base)['percentage']
    print('Four skill graders pass reference and empty controls. Wrong-trace and wrong-period controls fail.')


def read_events(output):
    return [json.loads(line) for line in output.splitlines() if line.startswith('{')]


def trial(root, base, seen, skill, variant, repeat):
    assert wait_for_splash('qwen36', 'UD-Q2_K_XL') == MODEL
    with tempfile.TemporaryDirectory(prefix='trial-', dir=root) as name:
        folder = Path(name)
        work = folder / 'workspace'
        work.mkdir()
        harness = shutil.copytree(ROOT / 'harness', folder / 'harness')
        # Reset all four prompt definitions, then vary the skill under test only.
        for member in TASKS:
            source = HERE / ('skill-pair-candidates' if variant == 'new' and member == skill else 'skill-pair-baseline')
            shutil.copyfile(source / f'{member}.md', harness / 'skills' / member / 'SKILL.md')
        active_skill = (harness / 'skills' / skill / 'SKILL.md').read_bytes()
        probe = harness / 'skill-pair-probe.mjs'
        probe.write_text(PROBE)
        prompt, tools = TASKS[skill]
        env = dict(os.environ, LOCAL_AGENT_HARNESS=str(harness), LOCAL_AGENT_DATA=str(folder / 'data'),
                   LOCAL_AGENT_HARNESS_DISABLED='0')
        cmd = [str(ROOT / 'bin/local-agent'), '--mode', 'json', '--no-session', '--tools', tools,
               '-e', str(probe), '-p', f'/skill:{skill} ' + prompt.format(base=base)]
        seen.clear()
        code, output, stderr, seconds = run_command(cmd, work, env, '', 120)
    events = read_events(output)
    messages = [event['message'] for event in events if event.get('type') == 'message_end']
    assistant = [message for message in messages if message.get('role') == 'assistant']
    final = assistant[-1] if assistant else {}
    answer = parse_answer(' '.join(block.get('text', '') for block in final.get('content', []) if block.get('type') == 'text'))
    success = {event['toolCallId'] for event in events if event.get('type') == 'tool_execution_end' and not event.get('isError')}
    calls = [(event['toolName'], event.get('args', {})) for event in events if event.get('type') == 'tool_execution_start'
             and event['toolCallId'] in success]
    loaded = any(block.get('type') == 'text' and f'<skill name="{skill}"' in block.get('text', '')
                 for message in messages if message.get('role') == 'user' for block in message.get('content', []))
    telemetry = [json.loads(line.removeprefix('QUANT-TELEMETRY ')) for line in stderr.splitlines()
                 if line.startswith('QUANT-TELEMETRY ')]
    checks = grade(skill, answer, calls, list(seen), base)
    ready = code == 0 and final.get('stopReason') == 'stop' and final.get('model') == MODEL and loaded and bool(telemetry)
    first_usage = {key: assistant[0].get('usage', {}).get(key) for key in ('input', 'cacheRead', 'cacheWrite')} if assistant else {}
    return dict(skill=skill, variant=variant, repeat=repeat, model=MODEL, ok=ready and all(checks.values()),
                skill_loaded=loaded, stop_reason=final.get('stopReason'), exit_code=code, seconds=seconds,
                skill_bytes=len(active_skill), skill_sha256=sha256(active_skill).hexdigest(), first_input=first_usage,
                settings=[dict(pair) for pair in sorted({tuple(sorted(row.items())) for row in telemetry}, key=str)],
                tools=dict(Counter(name for name, _ in calls)), checks=checks)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--validate', action='store_true')
    parser.add_argument('--repeats', type=int, default=3)
    parser.add_argument('--skill', action='append', choices=TASKS)
    args = parser.parse_args()
    if args.validate:
        validate()
        return
    seen = []
    with tempfile.TemporaryDirectory(prefix='skill-pairs-') as folder, server(seen, FIXTURE) as base:
        for repeat in range(1, args.repeats + 1):
            for index, skill in enumerate(args.skill or TASKS):
                order = ('old', 'new') if (repeat + index) % 2 else ('new', 'old')
                for variant in order:
                    print(json.dumps(trial(Path(folder), base, seen, skill, variant, repeat)), flush=True)


if __name__ == '__main__':
    main()
