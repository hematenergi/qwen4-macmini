// Capture one headless browser screenshot and report console errors.
import { validateUrl } from './domain.mjs';
import { withPage } from './browser.mjs';

export async function capturePage(url, viewport = 'desktop') {
  return withPage(url, viewport, async (page, openPage) => {
    const error = [];
    page.on('console', (m) => { if (m.type() === 'error') error.push(m.text().slice(0, 200)); });
    page.on('pageerror', (e) => error.push(String(e.message).slice(0, 200)));
    await openPage();
    await page.waitForTimeout(1500);
    validateUrl(page.url());
    const image = await page.screenshot({ type: 'jpeg', quality: 70 });
    const text = (await page.evaluate(() => document.body?.innerText || '')).slice(0, 1500);
    return { title: await page.title(), text, error: error.slice(0, 10), image: image.toString('base64') };
  });
}

export default function (pi) {
  pi.registerTool({
    name: 'capture_page',
    label: 'Capture Page',
    description: 'Capture a screenshot, visible text, and console errors for a web page, including localhost. Choose phone, tablet, or desktop.',
    parameters: { type: 'object', properties: { url: { type: 'string' }, viewport: { type: 'string', enum: ['phone', 'tablet', 'desktop'] } }, required: ['url'] },
    async execute(_id, p) {
      const h = await capturePage(p.url, p.viewport);
      return {
        content: [
          { type: 'text', text: `Title: ${h.title}\nConsole errors: ${h.error.join(' | ') || 'none'}\nVisible text:\n${h.text}` },
          { type: 'image', data: h.image, mimeType: 'image/jpeg' },
        ],
        details: {},
      };
    },
  });
}
