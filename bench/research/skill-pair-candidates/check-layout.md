---
name: check-layout
description: Check rendered layout at the requested screen sizes.
---

Use for clipping, overlap, alignment, visibility or disabled controls on a rendered page. For a broken click or submit action, reproduce the interaction separately. A static layout check cannot establish that the action works.

1. Pin down the URL, affected state, screen sizes, and exact elements. For phone and desktop, call `capture_page({"url":"http://localhost:3000","viewport":"phone"})` and repeat with `"desktop"`. Use the task's URL and any other requested viewport.
2. For each affected selector, call `inspect_elements({"url":"http://localhost:3000","selector":"#save","viewport":"phone"})` at each of those sizes. `count:0` means the selector matched nothing. If it should exist, verify the state and selector. If it matched hidden elements, report their visibility separately.
3. Check `clipped`, `overlaps`, and the `box` edges tied to the complaint. Clipping is geometric. Sibling overlap can be intentional, so check the screenshot before calling it a defect. An element below the fold can still be visible by scrolling. Compare the same selector and state across widths. A clean desktop screenshot can miss a phone-only defect.
4. After changing the page, repeat the same captures and selector measurements against the latest page. Report the viewport, selector, measured symptom and what the screenshot shows. If a capture or inspection fails, say which check is still open and why. A successful capture alone does not verify the layout.

Fictional example. On a pottery site, `#pickup-slot` is cut off inside the phone dialog. A screenshot shows the missing right edge and inspection reports `clipped:true` on phone and `false` on desktop. After the fix, capture both again and measure `#pickup-slot` on both before reporting the clipping resolved.
