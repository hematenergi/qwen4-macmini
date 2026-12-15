// Use Exa in place of little-coder's built-in websearch.
// Disable the original tool with --exclude-tools websearch.
import { readResponse } from './mcp.mjs';
import { httpError, networkError, createCache } from './network.mjs';

export function createSearch(fetcher = fetch, cache = createCache()) {
  return async (query, count = 6, signal) => {
    if (typeof query !== 'string' || !query.trim()) throw new Error('Provide a search query.');
    return cache(JSON.stringify([query, count]), async (abort) => {
      let res;
      try {
        const timeout = AbortSignal.timeout(15_000);
        res = await fetcher('https://mcp.exa.ai/mcp', {
          method: 'POST', signal: abort ? AbortSignal.any([abort, timeout]) : timeout,
          redirect: 'error',
          headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'web_search_exa', arguments: { query, numResults: count } } }),
        });
      } catch (err) {
        throw networkError(err);
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw httpError(res.status);
      }
      let data;
      try {
        data = await readResponse(res, 1);
      } catch (err) {
        if (err instanceof TypeError || err.name === 'TimeoutError') throw networkError(err);
        throw err;
      }
      if (data.error || data.result?.isError) {
        throw new Error('Search failed: ' + (data.error?.message ?? data.result.content?.[0]?.text ?? 'Exa error'));
      }
      return (data.result?.content || []).map((c) => c.text || '').join('\n').slice(0, 9000) || 'No results';
    }, signal);
  };
}

export const search = createSearch();

export default function (pi) {
  pi.registerTool({
    name: 'search_web',
    executionMode: 'sequential',
    label: 'Search Web',
    description: 'Search the web for uncertain or changing facts, including API and library behavior. Keep project code out of queries.',
    parameters: { type: 'object', properties: { query: { type: 'string', description: 'Search query' } }, required: ['query'] },
    async execute(_id, params, signal) {
      return { content: [{ type: 'text', text: await search(params.query, 6, signal) }], details: {} };
    },
  });
}
