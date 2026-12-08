# `@atlantica/cli`

Official zero-dependency command-line tool for **Atlantica AI** (`https://atlantica.ma`): sovereign Moroccan Darija & Tamazight chat, audio transcription (up to 25 MB), voice synthesis, Model Router (OpenRouter ZDR + ElevenLabs), MAD cost estimation, and offline deterministic Tifinagh script conversion.

Built for both developers and shell-based AI coding agents (`--json` on every command, clean exit codes, stdin/pipe support).

## Install

Published on JSR at [jsr.io/@atlantica/cli](https://jsr.io/@atlantica/cli):

```bash
# Run directly with Deno
deno run -A jsr:@atlantica/cli/bin --help

# Or install globally with Deno
deno install -gA -n atlantica jsr:@atlantica/cli/bin

# Add to a Node/npm project from JSR
npx jsr add @atlantica/cli

# Or run / install directly from GitHub with Node
npx github:AtlanticaAI/atlantica-cli --help
npm install -g github:AtlanticaAI/atlantica-cli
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

# 4. Route any OpenRouter ZDR model with streaming
atlantica chat "Summarize Morocco's 2011 Constitution in 3 bullets" \
  --model deepseek/deepseek-v4.1-flash-1017 --stream

# 5. Transcribe local Darija or Tamazight audio (up to 25 MB)
atlantica transcribe voice-note.m4a
atlantica transcribe tamazight.wav --model atlantica-asrt-1.0 --format verbose_json

# 6. Generate Darija voice-over MP3
atlantica speak "مرحبا بيكم في أتلانتيكا" --voice Sarah -o welcome.mp3

# 7. Offline deterministic Tamazight script conversion (free, no API key needed)
atlantica tifinagh "azul fellawen"
echo "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ" | atlantica tifinagh --to all
```

## Commands

| Command | Description | Needs API Key |
| --- | --- | --- |
| `atlantica login` | Save an Atlantica API key locally (`0600`) | Yes (prompt or `--api-key`) |
| `atlantica logout` | Remove the saved local API key | No |
| `atlantica whoami` | Show active account, MAD balance, and key source | Yes |
| `atlantica health` | Check `api.atlantica.ma/health` status (native, ASR, Router, ZDR) | No |
| `atlantica models` | List live Atlantica & Router models with MAD prices (`--kind`, `--lab`, `--zdr`, `--voices`) | No |
| `atlantica estimate <model>` | Estimate MAD cost for tokens (`--in`, `--out`), STT (`--seconds`), or TTS (`--chars`) | No |
| `atlantica chat [prompt]` | Chat completion (positional or stdin, `--model`, `--citations`, `--stream`, `--review`, `--cold-start`) | Yes |
| `atlantica transcribe <file>` | Local audio transcription up to 25 MB (`--model`, `--script`, `--dialect`, `--diarize`, `--format`) | Yes |
| `atlantica speak [text]` | Text-to-speech MP3 (`--model`, `--voice`, `--speed`, `--instructions`, `-o path\|-`) | Yes |
| `atlantica tifinagh [text]` | Offline IRCAM Neo-Tifinagh / Latin / Arabic converter (`--to tifinagh\|latin\|arabic\|all`) | No |
| `atlantica warmup [model]` | Pre-warm `atlantica-1.0`, `atlantica-asrd-1.0`, `atlantica-asrt-1.0` (or `--all`) | Yes |
| `atlantica init` | Scaffold `.env.example` and OpenAI-SDK starter (`--lang ts\|js\|python`) | No |

## Global Flags & Environment Variables

- `--json`: Structured JSON output for scripting and AI coding agents.
- `--api-key <key>` / `ATLANTICA_API_KEY`: API key (takes precedence over `~/.config/atlantica/config.json`).
- `--base-url <url>` / `ATLANTICA_BASE_URL`: Override API base URL (default: `https://api.atlantica.ma/v1`).
- `--site-url <url>` / `ATLANTICA_SITE_URL`: Override site origin for catalogue & account lookup (default: `https://atlantica.ma`).
- `--no-color` / `NO_COLOR`: Disable ANSI color output.

## Pair with Atlantica MCP

If your coding agent supports MCP (Claude Code, Codex, Antigravity, Grok Build, OpenCode), you can also connect directly to `https://atlantica.ma/mcp` via OAuth 2.1. See [https://atlantica.ma/mcp.md](https://atlantica.ma/mcp.md).

## License

Apache-2.0. See [LICENSE](./LICENSE).
