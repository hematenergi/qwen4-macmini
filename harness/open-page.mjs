import { validateUrl } from './domain.mjs';
import { createCache, fetchPage } from './network.mjs';

// Read long pages in text chunks or return short excerpts around a literal term.
const PAGE_SIZE = 20000;
export const htmlToText = (html) => html
  .replace(/<(script|style|noscript|svg)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<\/(p|div|li|h[1-6]|tr|pre|section|article)>|<br\s*\/?>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*/g, '\n').trim();

const load = createCache();

function excerpts(text, term, offset) {
  const literal = term.replace(/[.*+?^\x24{}()|[\]\\]/g, (character) => '\\' + character);
  const pattern = new RegExp(literal, 'giu');
  pattern.lastIndex = offset;
  const parts = [];
  let limit = offset;
  for (const matches of text.matchAll(pattern)) {
    const start = Math.max(limit, matches.index - 450);
    if (start > matches.index) continue;
    limit = Math.min(text.length, matches.index + matches[0].length + 450);
    parts.push('[' + start + '–' + limit + '] ' + text.slice(start, limit));
    if (parts.length === 4) break;
  }
  return parts.length
    ? parts.join('\n\n') + (parts.length === 4 && limit < text.length ? '\n\n[Use offset=' + limit + ' to continue searching.]' : '')
    : 'Term not found. Try a shorter phrase or check the spelling.';
}

export async function openPage(url, offset = 0, signal, search) {
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('The offset must be a nonnegative integer.');
  if (search !== undefined && (typeof search !== 'string' || !search.trim() || search.length > 100)) {
    throw new Error('Use a search term of 1 to 100 characters.');
  }
  const key = validateUrl(url).href;
  const text = await load(key, async (abort) => {
    const { mediaType, body } = await fetchPage(key, abort);
    return mediaType.includes('html') ? htmlToText(body) : body;
  }, signal);
  if (search !== undefined) return excerpts(text, search.trim(), offset);
  const end = Math.min(text.length, offset + PAGE_SIZE);
  const remainder = end < text.length ? `\n\n[Stopped at character ${end} of ${text.length}. Use offset=${end} to continue.]` : '';
  return text.slice(offset, end) + remainder;
}

export default function (pi) {
  pi.registerTool({
    name: 'open_page',
    label: 'Open Page',
    executionMode: 'sequential',
    description: 'Read one web page as text. Use search for excerpts around a literal term, or offset to continue reading a long page.',
    parameters: { type: 'object', properties: { url: { type: 'string' }, search: { type: 'string', description: 'Case-insensitive literal phrase of up to 100 characters' }, offset: { type: 'integer', description: 'Starting character offset, default 0' } }, required: ['url'] },
    async execute(_id, p, signal) {
      return { content: [{ type: 'text', text: await openPage(p.url, p.offset ?? 0, signal, p.search) }], details: {} };
    },
  });
}
