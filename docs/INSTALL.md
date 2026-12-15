# Install and operate `local-agent`

The macOS launcher is `bin/local-agent`. It uses Node, little-coder, a Playwright Chromium installation, and Splash with its API on port 8000. For the measured setup, see the [quantization report](../results/coding/report.md).

| Setting | Purpose |
|---|---|
| `LOCAL_AGENT_DEPS` | Dependency directory containing `little-coder/` and `browsers/`. Defaults to `~/.local/share/qwen4-macmini`. |
| `LOCAL_AGENT_NODE_ROOT` | Node distribution root containing `bin/node`. Defaults to the distribution found on PATH. |
| `LOCAL_AGENT_HARNESS` | Harness directory. Set it to the checkout's `harness/` when working from this repo. |
| `LOCAL_AGENT_DATA` | Agent configuration and project memory directory. Defaults to `~/.config/local-agent`. |

1. Set up little-coder 1.20.0 under `$LOCAL_AGENT_DEPS/little-coder`. Use Node 22.19 or newer in the Node 22 series. Install its matching Playwright Chromium build under `$LOCAL_AGENT_DEPS/browsers`. These prerequisites are separate from the repo.
2. Add the model profile from `config/little-coder-profile.json` to little-coder's `node_modules/little-coder/.pi/settings.json` model settings.
3. Start Splash with concurrency 1. Turn off **Text only** for image input.
4. From the checkout, run `LOCAL_AGENT_HARNESS="$PWD/harness" ./bin/local-agent`. Run it from a specific project workspace when working on real code.
5. Check the Splash status before switching models or running a live benchmark.

## Tools and settings

| Tool | Usage |
|---|---|
| `open_page`, `search_web` | Read paginated text and search via Exa. Use `open_page(url, search)` for a focused excerpt around a term. Successful responses are cached for 10 minutes. Network failures, HTTP 429, and HTTP 5xx are retried up to twice. |
| `capture_page`, `inspect_elements` | Capture screenshots and inspect selectors at phone, tablet, and desktop sizes. The tool reports total matches and details for up to 25 elements. `check-layout` guides phone and desktop comparison. |
| `BrowserNavigate` and related `Browser*` tools | Open pages, click, fill forms, and read results. |
| `save_note`, `delete_note` | Save and delete notes per project folder. `~/.config/local-agent/memory/` holds up to 8 KiB per project. Notes enter the next session's prompt. |
| `mcp_context7_*` | Search public Context7 documentation. Tools are available when MCP negotiation succeeds at startup. |

Edit `harness/settings.json` outside the sandbox and relaunch. The model can read the harness. The sandbox blocks writes to it and protects `~/.config/local-agent/agent/extensions` and `~/.config/local-agent/agent/settings.json`.

- `domain.block` and `domain.allow` accept exact hostnames or subdomain patterns such as `*.example.test`. An empty allowlist permits public hosts. The URL checks used by `open_page` and the Chromium proxy allow loopback unless explicitly blocked and reject metadata and link-local addresses. They also check redirects. In `bash` and related tools, the shell guard checks recognized command syntax. It supports literal HTTP(S) `curl -I` or `curl --head` calls and pins the approved DNS results. It disables curl config, proxies, URL globs, and redirects. The native Bash allowlist still applies.
- The macOS sandbox leaves outbound network access open. The same sandboxed process connects to Splash on loopback and makes the web tools' outbound connections. A model-only network profile would cut off those tools. Shell programs and interpreters can open their own connections, so the shell guard provides a command-level check. Use separate egress controls for workloads that require network isolation.
- `mcp` maps server names to Streamable HTTP URLs. The default contains only `https://mcp.context7.com/mcp`. Startup can proceed when a server is down. Send general documentation questions free of project code or data.
- `hooks` is empty by default. To enable one, add an object such as `{"glob":"**/*.md","argv":["/bin/echo","Markdown updated"],"timeoutMs":3000}`. A hook runs inside the sandbox after a successful matching `write` or `edit` and returns its result in the tool response. It executes owner-configured argv directly without interpolation of model input. The executable must be part of the system, launcher Node installation, or harness. Keep executable logic and configuration outside model-writable paths.
- `--skill` explicitly selects `harness/skills/*/SKILL.md`. Global and project skill discovery are disabled. little-coder can still read its bundled tool guidance. `dispatch` uses native little-coder child processes and inherits the sandbox. At child startup the preloader adds harness arguments, project AGENTS instructions, and the `websearch` and `webfetch` exclusions. Children work in the main session's folder and cannot call `dispatch`.
- Web acquisition stops after three failures without an intervening successful source read or browser navigation. Research runs also admit at most 12 tracked web calls. Search snippets do not reset the failure count. A new user turn restores the tools. The local Pi session keeps references to source results, the cutoff reason, and whether the model ended or aborted. [Web recovery smoke test](../results/research/web-recovery-smoke.md)

## Coding tools

- `check_project` accepts exact registered commands. Choose `npm test`, `npm run test|lint|typecheck|build`, `tsc --noEmit`, `pytest`, `cargo check|test`, or `go test|vet`. Supply the command in `commandName` and use `folder` for a subproject. Install compilers and dependencies ahead of time. The tool disables downloads through npm, Cargo, and Go, and disables npm pre/post scripts. Cargo needs a direct executable the sandbox can read. Rustup shims are denied to prevent toolchain downloads. An explicitly selected project script can run its own logic within the existing sandbox.
- `write` and `edit` trigger syntax checks for JS/JSX, TS/TSX, Python, plain JSON, and recognized JSONC. If Pi sees a candidate final answer with unchecked edits, it queues one project-check reminder. Successful syntax checks are silent. Use `check_project` for full project type checks. The existing guard redirects overwrites to `edit`. Incorrect or duplicate `oldText` gets an excerpt from the actual file.
- `outline_code` and `find_definition` parse JSX and TSX declarations. Broken JSX/TSX and ordinary JS, TS, Python, Go, and Rust use lexical lookup. Use `read` to inspect candidates. Dynamic syntax, aliases and cross-module resolution are limited.
- The launcher reads the model context limit from `/v1/models`. When Splash advertises two limits, it uses the lower value.

### Cargo from an installed toolchain

If PATH exposes only rustup shims, copy the already installed `stable` toolchain runtime into the checkout. Run this from the repo root.

```bash
node --input-type=module -e 'import { copyRust } from "./bench/harness/compiler-fixture.mjs"; copyRust("harness")'
```

`local-agent` uses the copy automatically when present. Set `LOCAL_AGENT_RUST_COPY=0` to disable it. For a live installation, replace `"harness"` with the live harness path and refresh the copy after `rustup update`. Cargo, rustc and rustdoc are selected directly from `harness/.rust-toolchain/`, which the harness protects from writes. `cargo check` and `cargo test` remain offline. Git ignores the copy. Direct Cargo from PATH also works when Cargo, rustc and rustdoc are available together.

Run `node --test bench/harness/test.mjs` to test without Splash. The suite uses the installed little-coder and Chromium, loopback HTTP fixtures, and temporary workspaces. The compiler cases require an available TypeScript runtime, Rust stable toolchain, and Go.

## Reproduce the benchmarks

These checks exercise the fixtures and graders without requesting a model.

```bash
node --test bench/harness/test.mjs bench/harness/research-recovery.test.mjs
python3 -B bench/agent/compare-quants.py validate
python3 -B bench/research/test_grader.py
zsh -n bin/local-agent
```

For coding, select Qwen4 UD-IQ2_M in Splash. Each task receives a clean workspace.

```bash
python3 -B bench/agent/compare-quants.py iq2 --suite medium --rounds 3
python3 -B bench/agent/compare-quants.py iq2 --suite small --rounds 1
```

For source-backed comparisons, use the research runner with the `verify-research` skill. Select the matching model in Splash and check that the server is idle before switching.

```bash
python3 -B bench/research/run.py qwen4 --set holdout --skill --thinking off --rounds 2
python3 -B bench/research/run.py qwen4 --set web --skill --thinking off --rounds 2
python3 -B bench/research/run.py qwen36 --set transfer --skill --thinking off --rounds 1
python3 -B bench/research/run.py qwen4 --set transfer --skill --thinking off --rounds 1
```

The optional GPT-6.2 Sol baseline uses the Codex CLI with synthetic inputs. The [coding](../results/coding/report.md) and [research baseline](../results/research/report.md) used the original prompts and tools. Running them with the English release produces new measurements. The [citation transfer pilot](../results/research/transfer-report.md) used the English harness. Local reruns are written under `runs/`.
