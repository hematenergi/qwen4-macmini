# Deep research across sources

**December 15, 2026 · Qwen3.6 UD-Q2_K_XL · Synthetic smoke test.** A fictional delivery network claimed 40% growth. That figure came from provisional scans in North district. An audit found a 24% increase in completed deliveries in North. An independent West district manifest covered only West.

| Control | What Qwen3.6 reported in the retained trial |
|---|---|
| Audit available | It cited the corrected North figure and left the network-wide claim open. |
| Audit unavailable | It left the corrected North figure unknown and cited the available district records. |

The retained version passed both controls through an installed local launcher. The eight synthetic attempts include earlier citation failures and a case where the grader missed a valid expression of uncertainty. One retained answer called a signed manifest audited without evidence. The checks cover the main finding, source links, and the limits of coverage. [Run records](qwen36-deep-research-smoke.jsonl)

Run `/skill:deep-research` in the public launcher. The public copy uses this repo's research tool names and shares the existing web recovery limits. The recorded model trials used the local launcher and tool names. [Skill instructions](../../harness/skills/deep-research/SKILL.md) · [Web recovery](web-recovery-smoke.md)
