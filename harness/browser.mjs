import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { validateUrl } from './domain.mjs';
import { startBrowserProxy } from './browser-proxy.mjs';

const dependencies = process.env.LOCAL_AGENT_DEPS ?? join(homedir(), '.local/share/qwen4-macmini');
const require = createRequire(join(dependencies, 'little-coder/node_modules/little-coder/package.json'));
export const VIEWPORTS = {
  phone: { width: 390, height: 844 },
  tablet: { width: 820, height: 1180 },
  desktop: { width: 1280, height: 800 },
};
const protectedEngines = new WeakSet();

export function loadBrowser() {
  const { chromium } = require('playwright');
  if (protectedEngines.has(chromium)) return chromium;
  // Install proxy handling on the shared Playwright instance before Browser tools launch.

  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (options = {}) => {
    const proxy = await startBrowserProxy();
    try {
      const browser = await launch({
        ...options,
        proxy: { server: proxy.address },
        args: [...(options.args || []), '--disable-quic', '--force-webrtc-ip-handling-policy=disable_non_proxied_udp'],
      });
      browser.once('disconnected', () => proxy.close());
      return browser;
    } catch (err) {
      proxy.close();
      throw err;
    }
  };
  protectedEngines.add(chromium);
  return chromium;
}

export default function (pi) {
  let failure;
  let activeDispatch;
  try {
    loadBrowser();
  } catch (err) {
    failure = err;
  }
  pi.on('tool_call', (event, ctx) => {
    if (event.toolName === 'dispatch') {
      if (!process.env.LOCAL_AGENT_ENTRY || process.env.LITTLE_CODER_SUBAGENT === '1') {
        return { block: true, reason: 'Dispatch is available only in the main local-agent session.' };
      }
      if (activeDispatch !== undefined) {
        return { block: true, reason: 'One dispatch batch is already active. Wait for its results. Each batch accepts up to four child tasks.' };
      }
      try {
        if (realpathSync(resolve(ctx.cwd, event.input?.cwd || '.')) !== realpathSync(ctx.cwd)) {
          return { block: true, reason: 'Child sessions must use the main session working directory.' };
        }
        event.input.cwd = realpathSync(ctx.cwd);
        // little-coder enforces the batch size.
        activeDispatch = event.toolCallId;
      } catch (err) {
        return { block: true, reason: 'Invalid child working directory: ' + err.message };
      }
    }
    if (!event.toolName.startsWith('Browser')) return;
    if (failure) return { block: true, reason: 'Could not load browser protections: ' + failure.message };
    if (event.toolName === 'BrowserNavigate') {
      try {
        validateUrl(event.input.url);
      } catch (err) {
        return { block: true, reason: err.message };
      }
    }
  });
  pi.on('turn_end', () => { activeDispatch = undefined; });
  pi.on('tool_result', (event) => {
    if (event.toolName === 'dispatch' && event.toolCallId === activeDispatch) activeDispatch = undefined;
    if (event.toolName !== 'BrowserNavigate' || event.isError) return;
    // The proxy returns HTTP 403 for denials. Also check the final URL.
    const navigate = event.content?.[0]?.text?.match(/^\[status=(\d+|\?)\] (\S+)/);
    if (!navigate) return;
    try {
      validateUrl(navigate[2]);
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: err.message }] };
    }
  });
}

export async function withPage(address, viewport, run) {
  const url = validateUrl(address);
  if (!Object.hasOwn(VIEWPORTS, viewport)) throw new Error('Choose phone, tablet, or desktop.');
  const browser = await loadBrowser().launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: VIEWPORTS[viewport], serviceWorkers: 'block' });
    return await run(page, async () => {
      const res = await page.goto(url.href, { waitUntil: 'load', timeout: 45_000 });
      validateUrl(page.url());
      if (res?.headers()['x-local-agent-blocked'] === '1') throw new Error('The page destination was blocked.');
    });
  } finally {
    await browser.close();
  }
}
