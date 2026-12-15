// Send one follow-up when a requested output file is missing.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const FILE_REQUEST = /\b(?:writeNotes(?:kan)?|buat(?:kan)?|notes(?:kan)?|hasilkan|write|create|save)\b(?:\s+(?!and\b)[\w-]+){0,4}?\s+[`'"]?((?:[\w-]+\/)*[\w-]+\.(?:txt|json|csv|md|py|js|ts|html|yaml|yml))\b/gi;
const NEGATED = /(?:\b(?:not|never|avoid|without|jangan)\b|\b(?:don|doesn|mustn|shouldn|can|won)['’]t)(?:\s+(?:ever|even|actually|also|automatically|directly|manually))*(?:\s+[\w-]+\s+or)?\s+$/i;

export function requestedFiles(prompt) {
  const requested = new Set();
  const forbidden = new Set();
  for (const match of prompt.matchAll(FILE_REQUEST)) {
    const files = NEGATED.test(prompt.slice(0, match.index)) ? forbidden : requested;
    files.add(match[1]);
  }
  return [...requested].filter(name => !forbidden.has(name));
}

const existsInProject = (cwd, name) =>
  existsSync(join(cwd, name)) ||
  (!name.includes('/') && readdirSync(cwd, { recursive: true }).some((p) => String(p).split('/').pop() === name));

export default function (pi) {
  let requested = [], alreadyReminded = false;
  pi.on('before_agent_start', async (event) => {
    const prompt = event.prompt || '';
    if (prompt.startsWith('Output check:')) return;
    alreadyReminded = false;
    requested = requestedFiles(prompt);
  });
  pi.on('agent_end', async (_event, ctx) => {
    if (alreadyReminded) return;
    const missing = requested.filter((name) => !existsInProject(ctx.cwd, name));
    if (!missing.length) return;
    alreadyReminded = true;
    pi.sendUserMessage(
      `Output check: ${missing.map((name) => `\`${name}\``).join(', ')} is missing from the working directory. ` +
      'If the file needs unavailable information or would be unsafe to create, explain why. ' +
      'If it was overlooked or saved under a different name, create it with the exact requested name.',
      { deliverAs: 'followUp' },
    );
  });
}
