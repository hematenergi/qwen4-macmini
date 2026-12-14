import { spawn } from 'node:child_process';

// Spawn without a shell. Bound the captured output and terminate the process group
// when the check times out or is cancelled.
export function runCheck(executable, args, { cwd, env, signal, timeoutMs }) {
  signal?.throwIfAborted();
  return new Promise((resolve) => {
    const child = spawn(executable, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let truncated = false;
    let error;
    const appendOutput = (text) => {
      output += text;
      if (output.length > 4000) {
        truncated = true;
        output = output.slice(-4000);
      }
    };
    child.stdout.setEncoding('utf8').on('data', appendOutput);
    child.stderr.setEncoding('utf8').on('data', appendOutput);
    function terminate(reason) {
      error = reason;
      if (!child.pid) return;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch (err) {
        if (err.code !== 'ESRCH') error += ' (' + err.message + ')';
      }
      child.stdout.destroy();
      child.stderr.destroy();
    }
    const cancel = () => terminate('Check cancelled.');
    const timer = setTimeout(() => terminate('Timed out'), timeoutMs);
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    child.once('error', (err) => { error ??= err.message; });
    child.once('close', (code, exitSignal) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      resolve({ code, ran: Boolean(child.pid), error: error || (exitSignal && 'Process stopped: ' + exitSignal),
        output: (truncated ? '[Earlier output truncated]\n' : '') + output.trim() });
    });
  });
}
