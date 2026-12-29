// @ts-self-types="./cli.d.ts"
import { CLI_VERSION, CliError } from "./client.mjs";
import { isInsecureUrl, resolveRuntime } from "./config.mjs";
import { createStyler, printJson } from "./format.mjs";
import { cmdLogin, cmdLogout, cmdWhoami } from "./commands/auth.mjs";
import { cmdHealth } from "./commands/health.mjs";
import { cmdEstimate, cmdModels } from "./commands/models.mjs";
import { cmdChat } from "./commands/chat.mjs";
import { cmdSpeak, cmdTranscribe } from "./commands/audio.mjs";
import { cmdTifinagh } from "./commands/tifinagh.mjs";
import { cmdWarmup } from "./commands/warmup.mjs";
import { cmdInit } from "./commands/init.mjs";
import { cmdBrowse, cmdFeatures, cmdSandbox, cmdWeb } from "./commands/features.mjs";

const COMMANDS = {
  login: cmdLogin,
  logout: cmdLogout,
  whoami: cmdWhoami,
  health: cmdHealth,
  models: cmdModels,
  estimate: cmdEstimate,
  chat: cmdChat,
  transcribe: cmdTranscribe,
  speak: cmdSpeak,
  tifinagh: cmdTifinagh,
  warmup: cmdWarmup,
  init: cmdInit,
  features: cmdFeatures,
  web: cmdWeb,
  browse: cmdBrowse,
  sandbox: cmdSandbox,
};

const OFFLINE_COMMANDS = new Set(["logout", "tifinagh", "init"]);

function printMainHelp() {
  process.stdout.write(
    [
      `atlantica v${CLI_VERSION} - Sovereign Moroccan AI CLI (https://atlantica.ma)`,
      "",
      "Usage: atlantica <command> [options]",
      "",
      "Commands:",
      "  login                       Save your Atlantica API key locally (~/.config/atlantica/config.json)",
      "  logout                      Remove saved local API key",
      "  whoami                      Show active account, MAD credit balance, and key source",
      "  health                      Check api.atlantica.ma health: native models, ASR, TTS, and retention",
      "  models                      List Atlantica models with live MAD prices",
      "  estimate <model>            Estimate MAD cost for chat tokens, STT seconds, or TTS chars",
      "  chat [prompt]               Chat with Atlantica 1.5 or 1.0 (supports --effort, --stream, --citations)",
      "  transcribe <file>           Transcribe local audio up to 25 MB (default: atlantica-asr-1.5)",
      "  speak [text]                Synthesize Darija speech with atlantica-tts-1.0 (karim, khadija, rachid)",
      "  features [list|enable|disable] Toggle Cloudflare & Modal capabilities on your account",
      "  web <search|fetch>          Search the web (SearXNG) or fetch a public URL as Markdown",
      "  browse <url>                Render a JS web page via Cloudflare Browser Rendering",
      "  sandbox exec <cmd>          Run isolated code/commands in a Modal Sandbox",
      "  tifinagh [text]             Offline deterministic Tamazight script converter (Tifinagh/Latin/Arabic)",
      "  warmup [model]              Pre-warm a native Atlantica model container",
      "  init                        Scaffold OpenAI-SDK starter files for Atlantica API",
      "",
      "Global options:",
      "      --json                  Emit machine-readable JSON output",
      "      --api-key <key>         Override ATLANTICA_API_KEY for this command",
      "      --base-url <url>        Override API base URL (default: https://api.atlantica.ma/v1)",
      "      --site-url <url>        Override site origin (default: https://atlantica.ma)",
      "      --no-color              Disable ANSI colors",
      "  -v, --version               Print version",
      "  -h, --help                  Show help (use `atlantica <command> --help` for command details)",
    ].join("\n") + "\n",
  );
}

function extractGlobalFlags(rawArgs) {
  const rest = [];
  const globals = {
    json: false,
    noColor: false,
    apiKey: "",
    baseUrl: "",
    siteUrl: "",
    version: false,
    help: false,
  };

  let commandSeen = false;
  let afterDoubleDash = false;
  for (let i = 0; i < rawArgs.length; i++) {
    const arg = rawArgs[i];
    if (afterDoubleDash) {
      rest.push(arg);
      continue;
    }
    if (arg === "--") {
      afterDoubleDash = true;
      rest.push(arg);
      continue;
    }
    if (arg === "--json") {
      globals.json = true;
    } else if (arg === "--no-color") {
      globals.noColor = true;
    } else if (arg === "--base-url" && i + 1 < rawArgs.length) {
      globals.baseUrl = rawArgs[++i];
    } else if (arg.startsWith("--base-url=")) {
      globals.baseUrl = arg.slice("--base-url=".length);
    } else if (arg === "--site-url" && i + 1 < rawArgs.length) {
      globals.siteUrl = rawArgs[++i];
    } else if (arg.startsWith("--site-url=")) {
      globals.siteUrl = arg.slice("--site-url=".length);
    } else if (arg === "--api-key" && i + 1 < rawArgs.length) {
      globals.apiKey = rawArgs[++i];
    } else if (arg.startsWith("--api-key=")) {
      globals.apiKey = arg.slice("--api-key=".length);
    } else if (!commandSeen && arg === "-k" && i + 1 < rawArgs.length) {
      globals.apiKey = rawArgs[++i];
    } else if (!commandSeen && (arg === "-v" || arg === "--version")) {
      globals.version = true;
    } else if (!commandSeen && (arg === "-h" || arg === "--help")) {
      globals.help = true;
    } else {
      if (!arg.startsWith("-")) commandSeen = true;
      rest.push(arg);
    }
  }

  return { globals, rest };
}

export async function runCli(rawArgs) {
  const { globals, rest } = extractGlobalFlags(rawArgs);

  if (globals.version) {
    if (globals.json) {
      printJson({ name: "@atlantica/cli", version: CLI_VERSION });
    } else {
      process.stdout.write(`${CLI_VERSION}\n`);
    }
    return 0;
  }

  const command = rest[0];
  if (globals.help || !command) {
    printMainHelp();
    return 0;
  }

  const handler = Object.hasOwn(COMMANDS, command) ? COMMANDS[command] : null;
  if (!handler) {
    const message = `Unknown command '${command}'. Run \`atlantica --help\` to see available commands.`;
    if (globals.json) {
      printJson({ error: { message, code: 2, status: null, details: null } });
    } else {
      process.stderr.write(`Error: ${message}\n`);
    }
    return 2;
  }

  const runtime = resolveRuntime({
    apiKey: globals.apiKey,
    baseUrl: globals.baseUrl,
    siteUrl: globals.siteUrl,
  });
  for (const url of [runtime.baseUrl, runtime.siteUrl]) {
    if (!OFFLINE_COMMANDS.has(command) && isInsecureUrl(url)) {
      process.stderr.write(`Warning: ${new URL(url).origin} is not HTTPS, so your API key would be sent unencrypted.\n`);
    }
  }
  const ctx = {
    json: globals.json,
    style: createStyler({ noColor: globals.noColor }),
    runtime,
    globalApiKey: globals.apiKey,
  };

  try {
    await handler(rest.slice(1), ctx);
    return 0;
  } catch (err) {
    const isParseArgsError = typeof err?.code === "string" && err.code.startsWith("ERR_PARSE_ARGS_");
    const exitCode = err instanceof CliError ? err.exitCode : isParseArgsError ? 2 : 1;
    const message = err instanceof Error ? err.message : String(err);
    if (globals.json) {
      printJson({
        error: {
          message,
          code: exitCode,
          status: err instanceof CliError ? err.status : null,
          details: err instanceof CliError ? err.details : null,
        },
      });
    } else {
      process.stderr.write(`${ctx.style.red("Error:")} ${message}\n`);
    }
    return exitCode;
  }
}
