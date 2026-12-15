# What the harness checks

The launcher gives the model tools and applies checks around their use. The table lists what each module is designed to prevent and how tests exercise it. **No per-module effect has been measured.** The [published paired results](../results/coding/harness-ab.md) compare the whole harness with the repository harness turned off. Both conditions kept little-coder and Pi. Those paired results were measured before the output-reminder and Git write-protection fixes.

| Module | Failure it addresses | Tests |
|---|---|---|
| [`browser-proxy.mjs`](browser-proxy.mjs) | A browser connects to a blocked destination, including after a redirect. | Through another module · Chromium navigation tests. |
| [`browser.mjs`](browser.mjs) | A browser starts without the local proxy, or a child starts another dispatch batch. | Direct · browser and dispatch tests. |
| [`capture-page.mjs`](capture-page.mjs) | A layout check lacks a screenshot or console diagnostics for the requested screen size. | Direct · Chromium screenshot test. |
| [`check-process.mjs`](check-process.mjs) | A project check hangs, leaves child processes running, or dumps excessive output. | Through another module · project-check execution tests. |
| [`code-navigation.mjs`](code-navigation.mjs) | An outline mistakes comments for declarations or follows a symlink outside the project. | Direct · navigation tests for JS, JSX, and TSX. |
| [`domain.mjs`](domain.mjs) | A managed web tool connects to a denied host or a denied address returned by DNS. | Direct · domain, DNS, and loopback tests. |
| [`edit-cycle.mjs`](edit-cycle.mjs) | A syntax mistake goes unnoticed, or a final answer arrives before the agent checks its edit. | Direct · syntax, reminder timing, and Pi integration tests. |
| [`exa-search.mjs`](exa-search.mjs) | A transient search failure ends the request or causes repeated identical lookups. | Direct · retry and cache tests. |
| [`hooks.mjs`](hooks.mjs) | A configured post-edit check is skipped or a failing hook stalls the session. | Direct · matching, failure, and timeout tests. |
| [`inspect-elements.mjs`](inspect-elements.mjs) | An agent misses clipping, overlap, or an element that is hidden at a given screen size. | Direct · Chromium layout tests. |
| [`js-parser.mjs`](js-parser.mjs) | JS or TS checks run project code or load project Babel settings. | Through another module · syntax and navigation tests. |
| [`launcher-options.mjs`](launcher-options.mjs) | A child loses local rules or uses tools the launcher disabled. | Direct · launcher and child process tests. |
| [`mcp.mjs`](mcp.mjs) | A slow or unavailable MCP server stalls startup or a tool call fails to read a streamed reply. | Direct · JSON, SSE, and unavailable-server tests. |
| [`memory.mjs`](memory.mjs) | Notes leak between projects or grow without a bound. | Direct · memory isolation and size tests. |
| [`model-splash.mjs`](model-splash.mjs) | The launcher uses a stale model profile or a context limit above the server's. | Direct · profile and file-replacement tests. |
| [`network.mjs`](network.mjs) | A managed request follows a blocked redirect, waits too long, or reads an oversized reply. | Through another module · page and search retry and redirect tests. |
| [`open-page.mjs`](open-page.mjs) | The agent misses a specific passage in a long page or uses HTML markup as evidence. | Direct · excerpt and page-fetch tests. |
| [`project-check.mjs`](project-check.mjs) | A project check runs an unregistered command, uses the wrong toolchain, or leaves the workspace. | Direct · command, path, and compiler tests. |
| [`project-path.mjs`](project-path.mjs) | A project-relative name or symlink leads outside the workspace. | Through another module · project-check and navigation tests. |
| [`required-files.mjs`](required-files.mjs) | A requested output is missing, or a reminder asks the agent to create a forbidden file. | Direct · requested-file and follow-up tests. |
| [`research-recovery.mjs`](research-recovery.mjs) | Web calls repeat after failures or an interruption loses track of available evidence. | Direct · retry cutoff, parallel admission, and cancellation tests. |
| [`sandbox.zsh`](sandbox.zsh) | The agent can overwrite protected launcher settings, extensions, Git hooks, or Git config. | Direct · macOS sandbox, checkout, and worktree tests. |
| [`settings.mjs`](settings.mjs) | Malformed settings or unknown policy fields go unnoticed at launch. | None · the launcher validates settings at startup. |
| [`shell-domain.mjs`](shell-domain.mjs) | A recognized shell network command avoids the URL checks, or a Bash call runs beyond its configured timeout. | Direct · command matching, URL pinning, and timeout tests. |

The macOS sandbox leaves outbound network access open. The shell guard checks recognized command syntax. The [installation guide](../docs/INSTALL.md#tools-and-settings) explains why network access stays open and how the web tools are filtered.

With the [launcher dependencies installed](../docs/INSTALL.md), run `node --test bench/harness/test.mjs bench/harness/*.test.mjs` from the repository root. Set `LOCAL_AGENT_DEPS` if the dependencies are outside the default location.

The [paired skill check](../results/research/skill-pairs.md) compares the original and expanded instructions for four skills on local Qwen3.6.

The [verified bugfix pilot](../results/coding/verified-bugfix.md) runs the same acceptance check before and after a repair. Its separate runner issues a verdict for the exact source revision it checked.
