# `@atlantica/cli`

Official zero-dependency command-line tool for **Atlantica AI** (`https://atlantica.ma`): sovereign Moroccan Darija & Tamazight chat, audio transcription (up to 25 MB), native Darija voice synthesis, Model Router (OpenRouter + ElevenLabs), async Batch API (50% off sync pricing), MAD cost estimation, and offline deterministic Tifinagh script conversion.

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

# 3. Chat with Atlantica 1.5 (Darija, Tamazight, Arabic, French) with Moroccan citations
atlantica chat "Chno kaygol lfasl 5 men dostour 2011?" --citations

# 4. Route any model through Atlantica Router with streaming
atlantica chat "Summarize Morocco's 2011 Constitution in 3 bullets" \
  --model deepseek/deepseek-v4.1-flash-1214 --stream

# 5. Submit an async batch job (50% off sync pricing)
atlantica batch submit prompts.jsonl --model anthropic/claude-sonnet-5.5
atlantica batch list
atlantica batch results batch_abc123 -o out.jsonl

# 6. Transcribe local Darija or Tamazight audio (up to 25 MB)
atlantica transcribe voice-note.m4a
atlantica transcribe tamazight.wav --language zgh --format verbose_json

# 7. Generate native Darija voice-over audio (15 MAD / 100K chars, ZDR)
atlantica speak "مرحبا بيكم في أتلانتيكا" -o welcome.mp3
atlantica speak "Salam, taman 250 dh m3a 15:00" --optimize -o promo.mp3
atlantica speak "Salam, marhba bik f Marrakech" --optimize-only

# 8. Offline deterministic Tamazight script conversion (free, no API key needed)
atlantica tifinagh "azul fellawen"
echo "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ" | atlantica tifinagh --to all
```

## Commands

| Command | Description | Needs API Key |
| --- | --- | --- |
| `atlantica login` | Save an Atlantica API key locally (`0600`) | Yes (prompt or `--api-key`) |
| `atlantica logout` | Remove the saved local API key | No |
| `atlantica whoami` | Show active account, MAD balance, gift credit, and key source | Yes |
| `atlantica health` | Check `api.atlantica.ma/health` status (native, ASR, TTS, Router, Batch, retention) | No |
| `atlantica models` | List live Atlantica & Router models with MAD prices (`--kind`, `--lab`, `--zdr`, `--voices`) | No |
| `atlantica estimate <model>` | Estimate MAD cost for tokens (`--in`, `--out`), STT (`--seconds`), or TTS (`--chars`, per 100K chars) | No |
| `atlantica chat [prompt]` | Chat completion (default `atlantica-1.5`, positional or stdin, `--model`, `--citations`, `--stream`, `--review`, `--cold-start`) | Yes |
| `atlantica batch <subcommand>` | Async OpenRouter batch jobs (`submit`, `list --status`, `get`, `results`, `cancel`, `delete`) | Yes |
| `atlantica transcribe <file>` | Local audio transcription up to 25 MB (default `atlantica-asr-1.5`, `-l`, `-f text`; `--script` and `--dialect` for Tamazight, `--diarize` for Scribe v3) | Yes |
| `atlantica speak [text]` | Text-to-speech (default native `atlantica-tts-1.0` / `karim`, `--optimize`, `--optimize-only`, `--diacritics`, `--response-format`, `-o path\|-`; the default `speech.<format>` is never overwritten without `--force`) | Yes |
| `atlantica tifinagh [text]` | Offline IRCAM Neo-Tifinagh / Latin / Arabic converter (`--to tifinagh\|latin\|arabic\|all`) | No |
| `atlantica warmup [model]` | Pre-warm `atlantica-1.5`, `atlantica-1.0`, `atlantica-asr-1.5`, `atlantica-asr-1.0`, `atlantica-tts-1.0` (or `--all`) | Yes |
| `atlantica init` | Scaffold `.env.example` and OpenAI-SDK starter (`--lang ts\|js\|python`) | No |

## Retries and exit codes

- An error event or a cut connection in the middle of `--stream` exits `1`, after printing the partial text.
- Requests that can cost credit (`chat`, `speak`, `transcribe`, `batch submit`) are not repeated on HTTP 503, because work done before it may be billed. They are retried on 429 and when the connection could not be opened.
- `batch results` follows pages by itself when the file is too large for one response. `--limit` sets the page size, `--after` the result to start from.
- Options that the chosen model would ignore are refused with exit code `2`, before any paid request.

## Data Retention

- **Native Atlantica models** (`atlantica-1.5`, `atlantica-1.0`, `atlantica-asr-1.5`, `atlantica-asr-1.0`, `atlantica-tts-1.0`): zero data retention (`X-Atlantica-ZDR: enforced`).
- **Router models** (OpenRouter chat/batch & ElevenLabs voice): standard provider retention (`X-Atlantica-ZDR: standard`, with data collection denied on OpenRouter).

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
