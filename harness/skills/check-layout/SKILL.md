---
name: check-layout
description: Check phone and desktop layouts for overlap, clipping, and alignment.
---

1. Call `capture_page` for the same URL with `phone` and `desktop`.
2. Choose CSS selectors for the main elements and the areas that look wrong. Call `inspect_elements` with the same selectors on both devices.
3. Check `clipped`, `overlaps`, and `box`. Compare left or top edges that should align. Use screenshots to distinguish intentional overlap from defects.
4. Report each finding with its device, selector, and evidence. Name areas that remain unchecked.
