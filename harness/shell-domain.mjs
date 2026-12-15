import { validateUrl, resolveDestination } from './domain.mjs';

const SHELL = new Set(['bash', 'Bash', 'ShellStart', 'ShellSession']);
// Match recognizable client commands. The process sandbox leaves outbound connections open.
const NETWORK_CLIENT = /(?:^|[;&|\n(\x60{]|\s-(?:exec|execdir|ok|okdir)\s|\bxargs\s(?:[^;&|\n]*\s)?)\s*(?:(?:env|command|exec|nohup|time|nice|then|do|else|!)\s+(?:-\S+\s+)*|[A-Za-z_]\w*=\S*\s+)*["'\\]?(?:[^\s"';&|]*\/)?(?:curl|wget2?|https?|httpie|xh|aria2c|s?ftp|scp|ssh|rsync|nc|ncat|netcat|telnet|socat|fetch)["']?(?=$|[\s;|&)<>])/i;
// Quoted separators do not start a command. Substitutions in double quotes still run.
const stripQuotedSeparators = (commandName) => commandName.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g,
  (k) => k.replace(k[0] === "'" ? /[;&|\n(\x60{]/g : /[;&|\n{]/g, '_'));
const PATTERNS = /^curl[ \t]+(?:-I|--head)[ \t]+((?:(?:https?:\/\/[^\s'"\\$<>&;|\x60()]+|'https?:\/\/[^'\r\n]+'|"https?:\/\/[^"\\$\x60\r\n]+")[ \t]*)+)$/;
const quote = (text) => "'" + text.replaceAll("'", "'\\''") + "'";

export async function restrictCurl(command, policy, resolver) {
  if (!NETWORK_CLIENT.test(stripQuotedSeparators(command))) return undefined;
  const matches = command.trim().match(PATTERNS);
  if (!matches) throw new Error('Use curl -I with a literal HTTP(S) URL and no extra options, or use open_page.');
  const target = matches[1].match(/'[^']+'|"[^"]+"|[^\t ]+/g);
  const pin = new Map();
  const url = [];
  for (const text of target) {
    const address = validateUrl(text.replace(/^['"]|['"]$/g, ''), policy);
    const host = address.hostname;
    const port = address.port || (address.protocol === 'https:' ? '443' : '80');
    // Check every URL and resolved address before issuing any request.
    const resolvedAddresses = await resolveDestination(address, resolver);
    if (!host.startsWith('[') && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      pin.set(host + ':' + port, resolvedAddresses.map(({ address, family }) => family === 6 ? '[' + address + ']' : address).join(','));
    }
    url.push(address.href);
  }
  const args = ['/usr/bin/curl', '-q', '--head', '--globoff', '--noproxy', '*', '--proto', '=http,https', '--max-time', '15'];
  for (const [server, address] of pin) args.push('--resolve', server + ':' + address);
  return [...args, '--', ...url].map(quote).join(' ');
}

export default function (pi) {
  pi.on('tool_call', async (event) => {
    if (!SHELL.has(event.toolName) || typeof event.input.command !== 'string') return;
    if (event.toolName === 'bash' || event.toolName === 'Bash') {
      const timeout = event.input.timeout === undefined ? 120 : event.input.timeout;
      if (!Number.isFinite(timeout) || timeout <= 0) {
        return { block: true, reason: 'The Bash timeout must be a positive number of seconds.' };
      }
      event.input.timeout = Math.min(timeout, 1800);
    }
    try {
      const safeArgs = await restrictCurl(event.input.command);
      if (safeArgs) event.input.command = safeArgs;
    } catch (err) {
      return { block: true, reason: err.message };
    }
  });
}
