# Citation transfer pilot

**December 14, 2026 · English harness.** Three fictional scenarios use official records on topics absent from the earlier benchmark. The questions require calculating a quantity from a specific source.

| Topic | Task | Required source |
|---|---|---|
| Survey units | Convert two cable lengths to meters using the international foot. | [NIST revised unit conversion factors](https://www.nist.gov/pml/us-surveyfoot/revised-unit-conversion-factors) |
| Record playback | Calculate the number of Voyager Golden Record rotations in 90 seconds. | [NASA Golden Record Cover](https://science.nasa.gov/mission/voyager/golden-record-cover/) |
| Lake mapping | Convert a fictional bottom elevation into depth using the survey lake level. | [NPS Crater Lake bathymetry](https://www.nps.gov/crla/learn/nature/bathymetry.htm) |

## Results

Qwen4 retrieved all three passages and cited all three official pages on the new topics when given their URLs. It scored the same with excerpts supplied and made no page opens in that condition. Qwen3.6 also retrieved all three passages, but the grader found none of the required case IDs in either final reply. Its zeros describe a response-format failure. Interpretation and citation quality are undetermined for those replies. Qwen3.6 reopened all three pages even with excerpts supplied.

| Model | Condition | Acquisition | Interpretation | Citation | Elapsed |
|---|---|---:|---:|---:|---:|
| [Qwen3.6 UD-Q2_K_XL](qwen36-transfer.jsonl) | Web | 3/3 | 0/3 (format) | 0/3 (format) | 35.5 s |
| [Qwen3.6 UD-Q2_K_XL](qwen36-transfer.jsonl) | Supplied | Supplied | 0/3 (format) | 0/3 (format) | 33.2 s |
| [Qwen4 UD-IQ2_M](qwen4-transfer.jsonl) | Web | 3/3 | 3/3 | 3/3 | 64.8 s |
| [Qwen4 UD-IQ2_M](qwen4-transfer.jsonl) | Supplied | Supplied | 3/3 | 3/3 | 29.5 s |

## Protocol

The [fixture](../../bench/research/transfer.json) fixes the questions, accepted official pages, reference values, and short passage signatures. Both conditions share the questions, list of official URLs, answer format, and available tool (`open_page`). The supplied condition adds short excerpts keyed by URL. Each condition runs in a fresh agent session. The first round runs web first. The runner reverses condition order on even rounds. Both conditions use thinking off and load the same research skill. All model inference ran locally.

- **Acquisition** counts claims whose expected passage is observed in an `open_page` result for the expected URL. The supplied condition marks web acquisition as not applicable and still records any observed passage retrieval. The scoring rule uses whitespace-normalized literal markers and can miss equivalent text presented in a different format.
- **Interpretation** counts correct numeric results independently of the citation and retrieval scores.
- **Citation** counts answers with exactly one URL matching the official page named in the question. URL query strings, fragments, and trailing slashes do not affect the score. The answer schema accepts numerically equal JSON integers and decimals and rejects booleans.
- **Elapsed time** covers the whole three-claim packet, including agent setup and tool calls, after Splash reports the expected model ready and idle.

The trace records observed opens of expected URLs separately from passage matches. Passage matches establish that the agent's tool-result event included the marked text. The trace stops at the tool-result boundary. Visibility in the next inference request and use of the passage remain unverified. The shared URL list makes this a test of passage retrieval and citation when the official pages are known. Discovery from unrestricted web search requires a separate comparison. The topics are new relative to the earlier benchmark, and model training exposure is unknown. A single pair per model leaves the effect of the skill and run-to-run variation open.

## Earlier attempts

With the full agent toolset and the initial prompt, [Qwen3.6 returned zero parseable cases](qwen36-transfer-initial.jsonl) in both conditions. The trace recorded official passages for all three web claims in 222.6 seconds, including passages returned in Exa search results. The supplied run took 101.8 seconds and also used web tools. The interpretation and citation zeros reflect missing structured answers. A second attempt with only search and page-opening tools hit Exa rate limits and repeated HTTP 404 responses. That attempt was stopped before the pair finished.
