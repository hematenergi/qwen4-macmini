---
name: check-layout
description: Check phone and desktop layouts for overlap, clipping, and alignment.
---

Use when asked whether a page looks right on phone or desktop, after a CSS or markup change, or before a page ships. Do not use for copy review, performance, or accessibility audits.

Before you start: get the exact URL, including the port for localhost. If the page needs a server or build that is not running, say so instead of guessing. Change the page only when the task asks for a fix.

1. Capture each viewport with `capture_page({"url":"<url>","viewport":"phone"})`, then `desktop`. Add `tablet` when the layout has a breakpoint between them. Read the console errors and visible text in each result. A blank page or a console error means the layout check is not meaningful yet, so report that first.
2. Choose selectors from what you saw: header, navigation, main content, the main call to action, repeated cards or rows, footer, and every element that looks wrong. Prefer a tag, id, or class over a positional selector.
3. Call `inspect_elements({"url":"<url>","selector":"<selector>","viewport":"phone"})` for each selector, then repeat on `desktop`. One call returns up to 25 matches, so one selector for a repeated card checks every card. A selector with zero matches is a wrong selector, not a pass.
4. Read each element. `clipped: true` means part of it sits outside the viewport or outside its scrolling parent. `overlaps: true` means it intersects a visible sibling. `box` gives x, y, width, and height. Compare the box edges of things that should align, such as the left edges of one column, the tops of cards in one row, or equal widths.
5. Judge every flag against the screenshot. Overlap can be intentional, like a badge on an image or a sticky header. Clipping can be intentional, like a carousel or truncated text. Call it a defect when text is cut off, a control is covered or unreachable, content spills past the screen, or aligned things differ by more than a few pixels.
6. If you changed something, capture and inspect again with the same selectors and report the before and after.

Report one line per finding: device, selector, what is wrong, the evidence (the flag and the box numbers), and the effect (blocks use, looks off, cosmetic). Then list what you did not check, such as other devices, an open menu, a logged-in view, or a scrolled position. If everything passed, name the selectors and devices that passed and do not claim the whole page is fine.

Mistakes to avoid: judging from one device, treating every overlap as a bug, reading a screenshot without the numbers, and reporting a pass for a selector that matched nothing.

Fictional example. A pricing page on phone shows `.plan-card` with `overlaps: true` for the third card and the footer. The box of the third card ends at y 1840 and the footer starts at y 1800. The screenshot shows the footer text over the card button. Report it as phone, `.plan-card:nth-child(3)`, overlaps the footer by 40 px, blocks use. On desktop the same selector shows no flags, so the problem is limited to phone.
