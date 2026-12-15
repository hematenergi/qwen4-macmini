const SEARCH = new Set(['search_web', 'cari_web', 'websearch']);
const PAGE = new Set(['open_page', 'buka_halaman', 'webfetch']);
const REMOTE_UI = new Set(['capture_page', 'inspect_elements', 'lihat_halaman', 'periksa_elemen']);
const RESEARCH_SKILL = /<skill name="(?:deep-research|verify-research|test-hypotheses|riset-terverifikasi|riset-hipotesis)"/;
const ENTRY = 'web-research-recovery';
const MAX_FAILURES = 3;
const MAX_RESEARCH_CALLS = 12;

function isRemote(address) {
  if (typeof address !== 'string') return false;
  try {
    const { protocol, hostname } = new URL(address);
    return ['http:', 'https:'].includes(protocol) &&
      !/^(?:localhost\.?|127\.[\d.]+|\[::1\])$/i.test(hostname);
  } catch {
    return false;
  }
}

function failureOf(event, text, status) {
  const http = status >= 400 ? status : null;
  if (!event.isError) {
    if (http) return `http_${http}`;
    if (/^(?:Sumber dibuka \S+\s+)?(?:Term not found|Istilah tidak ditemukan|tidak ada hasil|no results\.?$)/i.test(text) || !text.trim()) {
      return 'no_content';
    }
    return null;
  }
  const code = text.match(/\b(?:HTTP|status[ =])\s*([45]\d\d)\b/i)?.[1] ?? http;
  if (code) return `http_${code}`;
  if (/\b(?:ETIMEDOUT|TimeoutError|timed out|timeout|batas waktu)\b/i.test(text)) return 'timeout';
  if (/\b(?:ECONNREFUSED|ECONNRESET|ENETUNREACH|ENOTFOUND|EAI_AGAIN|ERR_TUNNEL_CONNECTION_FAILED)\b/i.test(text)) return 'connection_error';
  if (/\b(?:AbortError|aborted|cancelled|canceled)\b/i.test(text)) return 'aborted';
  return 'tool_error';
}

function callKind({ toolName, input }, browserRemote) {
  if (SEARCH.has(toolName)) return 'search';
  if (PAGE.has(toolName) && isRemote(input?.url)) return 'source';
  if (toolName === 'ambil_candle_pasar') return 'source';
  if (toolName === 'BrowserNavigate' && isRemote(input?.url)) return 'navigation';
  if (REMOTE_UI.has(toolName) && isRemote(input?.url)) return 'browser';
  if (toolName !== 'BrowserNavigate' && toolName.startsWith('Browser') && browserRemote) {
    return toolName === 'BrowserExtract' ? 'source' : 'browser';
  }
}

export default function (pi) {
  const pending = new Map();
  let explicitResearch = false;
  let research = false;
  let browserRemote = false;
  let stopReason;
  let attempts = 0;
  let consecutiveFailures = 0;
  let savedReads = 0;
  let recentFailures = [];
  let evidence = [];
  let hiddenTools = [];

  function snapshot(phase, modelStop = null, signalAborted = false) {
    pi.appendEntry(ENTRY, { phase, reason: stopReason ?? null, model_stop: modelStop, signal_aborted: signalAborted,
      attempts, consecutive_failures: consecutiveFailures, saved_reads: savedReads,
      failures: [...recentFailures], evidence: [...evidence] });
  }

  function notice() {
    const why = stopReason === 'repeated_failures' ? 'three consecutive web failures' : 'the research web-call limit';
    return `Web research stopped after ${why}. Use the ${savedReads} saved source reads and any supplied evidence. ` +
      'Say what could not be verified and finish this turn.';
  }

  function stop(reason) {
    stopReason = reason;
    snapshot('cutoff');
    if (!research) return;
    const tools = pi.getActiveTools();
    hiddenTools = tools.filter(name => SEARCH.has(name) || PAGE.has(name) || name === 'ambil_candle_pasar' ||
      (explicitResearch && (REMOTE_UI.has(name) || name.startsWith('Browser') || name === 'dispatch')));
    pi.setActiveTools(tools.filter(name => !hiddenTools.includes(name)));
  }

  pi.on('before_agent_start', ({ prompt = '' }) => {
    if (hiddenTools.length) pi.setActiveTools([...new Set([...pi.getActiveTools(), ...hiddenTools])]);
    explicitResearch = research = RESEARCH_SKILL.test(prompt);
    pending.clear();
    attempts = consecutiveFailures = savedReads = 0;
    recentFailures = [];
    evidence = [];
    hiddenTools = [];
    stopReason = undefined;
  });

  pi.on('tool_call', event => {
    if (stopReason && explicitResearch && event.toolName === 'dispatch') return { block: true, reason: notice() };
    const kind = callKind(event, browserRemote);
    if (!kind) return;
    if (stopReason) return { block: true, reason: notice() };
    if (kind === 'search' || PAGE.has(event.toolName) || event.toolName === 'ambil_candle_pasar') research = true;
    if (research && attempts >= MAX_RESEARCH_CALLS) {
      stop('call_limit');
      return { block: true, reason: notice() };
    }
    // Pi may admit every member of a parallel batch before executing one.
    if (pending.size + consecutiveFailures >= MAX_FAILURES) {
      return { block: true, reason: 'Wait for the current web results before trying another source.' };
    }
    attempts++;
    pending.set(event.toolCallId, kind);
  });

  pi.on('turn_end', () => pending.clear());

  pi.on('tool_result', event => {
    const kind = pending.get(event.toolCallId);
    pending.delete(event.toolCallId);
    const text = event.content?.find(item => item.type === 'text')?.text ?? '';
    const navigation = event.toolName === 'BrowserNavigate' ? text.match(/^\[status=(\d+|\?)\] (\S+)/) : null;
    if (navigation) browserRemote = isRemote(navigation[2]);
    if (!kind) return;

    const failure = failureOf(event, text, Number(navigation?.[1]));
    const reference = { tool: event.toolName, call_id: event.toolCallId };
    if (failure) {
      consecutiveFailures++;
      recentFailures = [...recentFailures, { ...reference, kind: failure }].slice(-MAX_RESEARCH_CALLS);
      if (!stopReason && consecutiveFailures >= MAX_FAILURES) stop('repeated_failures');
    } else if (kind === 'source' || kind === 'navigation') {
      consecutiveFailures = 0;
      if (kind === 'source') {
        savedReads++;
        evidence = [...evidence, reference].slice(-MAX_RESEARCH_CALLS);
        snapshot('checkpoint');
      }
    }
    if (stopReason) {
      return { isError: Boolean(failure), content: [...(event.content ?? []), { type: 'text', text: notice() }] };
    }
    if (failure?.startsWith('http_') && navigation) return { isError: true };
  });

  pi.on('agent_end', ({ messages = [] }, ctx) => {
    if (!attempts) return;
    const modelStop = messages.findLast(message => message.role === 'assistant')?.stopReason;
    snapshot('ended', modelStop ?? null, Boolean(ctx?.signal?.aborted));
  });
}
