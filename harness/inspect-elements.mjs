import { withPage } from './browser.mjs';

export async function inspect(url, selector, viewport = 'desktop') {
  if (typeof selector !== 'string' || !selector.trim()) throw new Error('Provide a CSS selector.');
  return withPage(url, viewport, async (page, openPage) => {
    await openPage();
    return page.locator('css=' + selector).evaluateAll((elements) => {
      const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const isVisible = (el, rect) => rect.width > 0 && rect.height > 0 &&
        el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      const result = elements.slice(0, 25).map((el) => {
        const rect = el.getBoundingClientRect();
        const visible = isVisible(el, rect);
        let clipped = visible && (rect.left < 0 || rect.right > document.documentElement.clientWidth);
        for (let parent = el.parentElement; visible && parent; parent = parent.parentElement) {
          const css = getComputedStyle(parent);
          const frame = parent.getBoundingClientRect();
          const left = frame.left + parent.clientLeft;
          const top = frame.top + parent.clientTop;
          // The root scrolls vertically. Content below the viewport does not imply clipping.
          if (parent === document.scrollingElement) continue;
          clipped ||= css.overflowX !== 'visible' && (rect.left < left || rect.right > left + parent.clientWidth);
          clipped ||= css.overflowY !== 'visible' && (rect.top < top || rect.bottom > top + parent.clientHeight);
        }
        const overlaps = visible && [...(el.parentElement?.children ?? [])].some((sibling) => {
          if (sibling === el) return false;
          const box = sibling.getBoundingClientRect();
          return isVisible(sibling, box) && intersects(rect, box);
        });
        const ariaChecked = el.getAttribute('aria-checked');
        return {
          text: (el.innerText ?? el.textContent ?? '').trim().slice(0, 500),
          visible,
          disabled: el.matches(':disabled') || el.closest('[aria-disabled="true"]') !== null,
          checked: el.indeterminate || ariaChecked === 'mixed' ? 'mixed'
            : typeof el.checked === 'boolean' ? el.checked : ariaChecked === 'true',
          box: visible ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null,
          clipped,
          overlaps,
        };
      });
      return { count: elements.length, elements: result };
    });
  });
}

export default function (pi) {
  pi.registerTool({
    name: 'inspect_elements', label: 'Inspect Elements',
    description: 'Inspect up to 25 CSS selector matches. Report viewport bounds, clipping, and sibling overlap.',
    parameters: {
      type: 'object', required: ['url', 'selector'],
      properties: {
        url: { type: 'string' }, selector: { type: 'string' },
        viewport: { type: 'string', enum: ['phone', 'tablet', 'desktop'] },
      },
    },
    async execute(_id, p) {
      const result = await inspect(p.url, p.selector, p.viewport);
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: result };
    },
  });
}
