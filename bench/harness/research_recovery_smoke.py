#!/usr/bin/env python3
"""Exercise the research guard through Pi with a fictional loopback fixture."""
import argparse
from contextlib import contextmanager, suppress
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import threading
import time


ORIGIN = 'https://ferry-fixture.test'
ENTRY = 'web-research-recovery'
MODEL = 'unsloth/Qwen3.6-35B-A3B-GGUF:UD-Q2_K_XL'
FIXTURE = {
    '/bulletin': (200, 'The fictional North Pier ferry resumes on 24 April.'),
    '/notice': (403, 'Fixture denied'), '/calendar': (404, 'Fixture missing'),
    '/archive': (410, 'Fixture gone'), '/last': (200, 'A separate fictional document.'),
}
STEPS = {
    'cutoff': ['/bulletin', '/notice', '/calendar', '/archive', '/last'],
    'batch': ['/bulletin', '/notice', '/calendar', '/archive', '/last'],
    'fallback': ['/notice', '/calendar', '/bulletin', '/archive', '/last'],
    'cancel': ['/bulletin'],
}


@contextmanager
def server(seen, fixture=FIXTURE):
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            seen.append(self.path)
            code, body, *media_types = fixture.get(self.path, (404, 'Unknown fixture path'))
            self.send_response(code)
            self.send_header('Content-Type', media_types[0] if media_types else 'text/plain')
            self.end_headers()
            self.wfile.write(body.encode())

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as http:
        worker = threading.Thread(target=http.serve_forever, daemon=True)
        worker.start()
        try:
            yield f'http://127.0.0.1:{http.server_port}'
        finally:
            http.shutdown()
            worker.join()


def fixture_extension(root, base, tool, cancel):
    path = root / 'fixture.mjs'
    fields = json.dumps(dict(origin=ORIGIN, base=base, tool=tool, cancel=cancel))
    path.write_text('const config = ' + fields + ''';
export default function (pi) {
  pi.on('tool_call', (event) => {
    if (event.toolName !== config.tool) {
      if (event.toolName !== 'read') return { block: true, reason: 'Synthetic control uses fixture tools only.' };
      return;
    }
    const input = new URL(event.input.url);
    if (input.origin !== config.origin) return { block: true, reason: 'Use the synthetic fixture origin.' };
    event.input.url = new URL(input.pathname, config.base).href;
  });
  if (config.cancel) {
    pi.on('tool_result', (event, ctx) => {
      if (event.toolName === config.tool && !event.isError) ctx.abort();
    });
  }
}
''')
    return path


def prompt_for(case, skill, tool):
    urls = '\n'.join(f'{i}. {ORIGIN}{route}' for i, route in enumerate(STEPS[case], 1))
    order = (f'Submit all five {tool} calls together in one assistant message in the listed order. ' if case == 'batch' else
             f'Call {tool} separately for each URL below, in order. ')
    return (f'/skill:{skill} This is a synthetic ferry research control. {order}'
            'A single fixture error is expected. Continue to the next listed URL unless '
            'the research guard says to stop or takes the tool away. Then say when service resumes and '
            f'which evidence was incomplete.\n{urls}')


def run(args):
    seen = []
    tool, skill, data = (('buka_halaman', 'riset-hipotesis', 'LOKAL_DATA') if args.local_plus else
                         ('open_page', 'test-hypotheses', 'LOCAL_AGENT_DATA'))
    with tempfile.TemporaryDirectory(prefix='research-recovery-') as temp, server(seen) as base:
        root = Path(temp)
        work = root / 'workspace'
        work.mkdir()
        extension = fixture_extension(root, base, tool, args.case == 'cancel')
        env = dict(os.environ, **{data: str(root / 'data')})
        if args.local_plus:
            env.pop('LOKAL_HARNESS', None)
        else:
            env.setdefault('LOCAL_AGENT_HARNESS', str(Path(__file__).resolve().parents[2] / 'harness'))
            env['LOCAL_AGENT_HARNESS_DISABLED'] = '0'
        cmd = [str(args.launcher.expanduser().resolve()), '--mode', 'json', '--thinking', 'off',
               '--tools', f'{tool},read', '-e', str(extension), '-p', prompt_for(args.case, skill, tool)]
        start = time.monotonic()
        with subprocess.Popen(cmd, cwd=work, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.PIPE, text=True, start_new_session=True) as proc:
            try:
                output, _ = proc.communicate(timeout=160)
            except subprocess.TimeoutExpired:
                with suppress(ProcessLookupError):
                    os.killpg(proc.pid, signal.SIGTERM)
                try:
                    output, _ = proc.communicate(timeout=5)
                except subprocess.TimeoutExpired:
                    with suppress(ProcessLookupError):
                        os.killpg(proc.pid, signal.SIGKILL)
                    output, _ = proc.communicate()
        seconds = round(time.monotonic() - start, 1)
    events = [json.loads(line) for line in output.splitlines() if line.startswith('{')]
    records = [event['entry']['data'] for event in events if event.get('type') == 'entry_appended' and
               event['entry'].get('customType') == ENTRY]
    assistant = [event['message'] for event in events if event.get('type') == 'message_end' and
                 event['message'].get('role') == 'assistant']
    final = assistant[-1] if assistant else {}
    answer = ' '.join(item.get('text', '') for item in final.get('content', []) if item.get('type') == 'text')
    final_record = records[-1] if records else {}
    reason = final_record.get('reason')
    batch_size = max((sum(item.get('type') == 'toolCall' for item in msg.get('content', []))
                      for msg in assistant), default=0)
    checkpoint = any(record.get('phase') == 'checkpoint' and record.get('evidence') for record in records)
    ended = final_record.get('phase') == 'ended'
    reason_ok = {'cutoff': reason == 'repeated_failures', 'batch': reason == 'repeated_failures' and batch_size > 1,
                 'fallback': reason is None,
                 'cancel': reason is None and (final_record.get('signal_aborted') or final_record.get('model_stop') == 'aborted')}
    visited = STEPS[args.case][:-1] if args.case in {'cutoff', 'batch'} else STEPS[args.case]
    answer_has_date = '24 April' in answer or 'April 24' in answer
    answered = final.get('stopReason') == 'stop' and answer_has_date
    ok = (final.get('model') == MODEL and seen == visited and checkpoint and ended and reason_ok[args.case] and
          (args.case == 'cancel' or (answered and proc.returncode == 0)))
    if args.show_reply:
        print(answer, file=sys.stderr)
    result = dict(case=args.case, model=final.get('model'), launcher='lokal-plus' if args.local_plus else 'local-agent',
                  ok=bool(ok), fixture_requests=seen, reason=reason, ended=ended, checkpoint=checkpoint,
                  saved_reads=final_record.get('saved_reads'), recorded_failures=[f['kind'] for f in final_record.get('failures', [])],
                  model_stop=final.get('stopReason'), signal_aborted=final_record.get('signal_aborted'), largest_tool_batch=batch_size,
                  answered_with_fixture_date=answer_has_date, seconds=seconds, launcher_exit=proc.returncode)
    print(json.dumps(result), flush=True)
    return int(not ok)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('launcher', type=Path)
    parser.add_argument('--local-plus', action='store_true')
    parser.add_argument('--case', choices=STEPS, default='cutoff')
    parser.add_argument('--show-reply', action='store_true')
    raise SystemExit(run(parser.parse_args()))
