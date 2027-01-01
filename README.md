# `@atlantica/cli`

Official zero-dependency command-line tool for **Atlantica AI** (`https://atlantica.ma`): sovereign Moroccan Darija & Tamazight chat, audio transcription (up to 25 MB), native Darija voice synthesis, MAD cost estimation, and offline deterministic Tifinagh script conversion.

Built for both developers and shell-based AI coding agents (`--json` on every command, clean exit codes, stdin/pipe support).

## Install

Published on JSR at [jsr.io/@atlantica/cli](https://jsr.io/@atlantica/cli):

```bash
# Run directly with Deno
deno run -A jsr:@atlantica/cli/bin --help

# Or install globally with Deno
deno install -gA -n atlantica jsr:@atlantica/cli/bin

# Or run / install directly from GitHub with Node
npx github:AtlanticaAI/CLI --help
npm install -g github:AtlanticaAI/CLI

# Use it as a library in a Node project (this does not install the `atlantica` command)
npx jsr add @atlantica/cli
```

Requires Node.js `>= 18.18.0` or Deno.

## Quickstart

```bash
# 1. Authenticate (saves your key to ~/.config/atlantica/config.json with 0600 permissions)
atlantica login
# Or pass an env var (ideal for CI & coding agents):
export ATLANTICA_API_KEY="atl_live_..."

# 2. Check your account & MAD credit balance
atlantica whoami

# 3. Chat with Atlantica 1.0 (Darija, Tamazight, Arabic, French) with Moroccan citations
atlantica chat "Chno kaygol lfasl 5 men dostour 2011?" --citations

# 4. Stream the answer as it arrives
atlantica chat "Summarize Morocco's 2011 Constitution in 3 bullets" --stream

# 5. Transcribe local Darija or Tamazight audio (up to 25 MB)
atlantica transcribe voice-note.m4a
atlantica transcribe tamazight.wav --language zgh --format verbose_json

# 6. Generate native Darija voice-over audio (15 MAD / 100K chars, ZDR; voices karim, khadija, rachid)
atlantica speak "مرحبا بيكم في أتلانتيكا" -o welcome.mp3
atlantica speak "Salam, taman 250 dh m3a 15:00" --voice khadija --optimize -o promo.mp3
atlantica speak "Salam, marhba bik f Marrakech" --optimize-only

# 7. Offline deterministic Tamazight script conversion (free, no API key needed)
atlantica tifinagh "azul fellawen"
echo "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ" | atlantica tifinagh --to all

# 8. Manage optional platform capabilities, web search/fetch, headless browser, and sandbox
atlantica features
atlantica features enable web_search browser_rendering sandbox
atlantica web search "Moroccan tax code 2026" --limit 5
atlantica web fetch https://atlantica.ma
atlantica browse https://atlantica.ma --mode markdown
atlantica sandbox exec "python3 -c 'print(6 * 7)'" --runtime python --timeout 30
```

## Commands

| Command | Description | Needs API Key |
| --- | --- | --- |
| `atlantica login` | Save an Atlantica API key locally (`0600`) | Yes (prompt or `--api-key`) |
| `atlantica logout` | Remove the saved local API key | No |
| `atlantica whoami` | Show active account, MAD balance, gift credit, and key source | Yes |
| `atlantica health` | Check `api.atlantica.ma/health` status (native models, ASR, TTS, retention) | No |
| `atlantica models` | List live Atlantica models with MAD prices (`--kind`, `--search`, `--voices`; cached locally for 1 hour) | No |
| `atlantica estimate <model>` | Estimate MAD cost for tokens (`--in`, `--out`), STT (`--seconds`), or TTS (`--chars`, per 100K chars) | No |
| `atlantica chat [prompt]` | Chat completion (default `atlantica-1.0`, also `atlantica-flash-1.0`; positional or stdin, `--model`, `--effort`, `--citations`, `--stream`, `--cold-start`) | Yes |
| `atlantica transcribe <file>` | Local audio transcription up to 25 MB (default `atlantica-asr-1.5`, also `atlantica-asrt-1.5`; `-l`, `-f text`; `--script` and `--dialect` for Tamazight) | Yes |
| `atlantica speak [text]` | Text-to-speech with `atlantica-tts-1.0` (`--voice karim\|khadija\|rachid`, default `karim`; `--optimize`, `--optimize-only`, `--diacritics`, `--response-format`, `-o path\|-`; the default `speech.<format>` is never overwritten without `--force`) | Yes |
| `atlantica features [list\|enable\|disable]` | List or toggle optional platform capabilities (`rag`, `web_search`, `web_fetch`, `browser_rendering`, `doc_convert`, `embeddings`, `vision`, `sandbox`) | Yes |
| `atlantica web <search\|fetch>` | Search the web (`--limit 1..20`, `--language`) or fetch a public `http(s)` URL as Markdown | Yes |
| `atlantica browse <url>` | Render a JS web page via managed headless browser (`--mode markdown\|content\|screenshot\|pdf\|links`) | Yes |
| `atlantica sandbox exec <cmd>` | Run isolated code/commands in an ephemeral sandbox (`--runtime bash\|python\|node`, `--timeout 1..300`, `--network`; propagates remote exit code) | Yes |
| `atlantica tifinagh [text]` | Offline IRCAM Neo-Tifinagh / Latin / Arabic converter (`--to tifinagh\|latin\|arabic\|all`) | No |
| `atlantica warmup [model]` | Pre-warm `atlantica-1.0`, `atlantica-flash-1.0`, `atlantica-asr-1.5`, `atlantica-asrt-1.5`, `atlantica-asr-1.0`, `atlantica-tts-1.0` (or `--all`) | Yes |
| `atlantica init` | Scaffold `.env.example` and OpenAI-SDK starter (`--lang ts\|js\|python`) | No |

## Retries and exit codes

- An error event or a cut connection in the middle of `--stream` exits `1`, after printing the partial text.
- Requests that can cost credit (`chat`, `speak`, `transcribe`, `web`, `browse`, `sandbox`) are not repeated on HTTP 503, because work done before it may be billed. They are retried on 429 and when the connection could not be opened.
- Options that the chosen model or command would ignore or reject are refused with exit code `2`, before any paid request.
- `atlantica sandbox exec` propagates the remote command's `exit_code` as the CLI exit code.

## Data Retention

The API serves only Atlantica's own models (`atlantica-1.0`, `atlantica-flash-1.0`, `atlantica-asr-1.5`, `atlantica-asr-1.0`, `atlantica-tts-1.0`), all with zero data retention (`X-Atlantica-ZDR: enforced`).

## Global Flags & Environment Variables

- `--json`: Structured JSON output for scripting and AI coding agents.
- `--api-key <key>` / `ATLANTICA_API_KEY`: API key (accepted anywhere on the command line; takes precedence over `~/.config/atlantica/config.json`).
- `--base-url <url>` / `ATLANTICA_BASE_URL`: Override API base URL (default: `https://api.atlantica.ma/v1`).
- `--site-url <url>` / `ATLANTICA_SITE_URL`: Override site origin for catalogue & account lookup (default: `https://atlantica.ma`).
- `--no-color` / `NO_COLOR`: Disable ANSI color output.

## Pair with Atlantica MCP

If your coding agent supports MCP (Claude Code, Codex, Antigravity, Grok Build, OpenCode), you can also connect directly to `https://atlantica.ma/mcp` via OAuth 2.1. See [https://atlantica.ma/mcp.md](https://atlantica.ma/mcp.md).

## License

Apache-2.0. See [LICENSE](./LICENSE).
