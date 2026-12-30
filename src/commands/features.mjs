import { parseArgs } from "node:util";
import {
  CliError,
  getFeatures,
  updateFeatures,
  webSearch,
  webFetch,
  browserRender,
  sandboxExec,
} from "../client.mjs";
import { printJson } from "../format.mjs";

const FEATURE_KEYS = new Set([
  "rag",
  "web_search",
  "web_fetch",
  "browser_rendering",
  "doc_convert",
  "embeddings",
  "vision",
  "sandbox",
]);

const BROWSE_MODES = new Set(["markdown", "content", "screenshot", "pdf", "links"]);
const SANDBOX_RUNTIMES = new Set(["bash", "python", "node"]);

function validateHttpUrl(raw, label = "URL") {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new CliError(`Invalid ${label}: '${raw}' (expected an http:// or https:// URL).`, { code: 2 });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new CliError(`Invalid ${label}: '${raw}' (expected an http:// or https:// URL).`, { code: 2 });
  }
  return parsed.toString();
}

export async function cmdFeatures(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: { help: { type: "boolean", short: "h", default: false } },
    allowPositionals: true,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica features [list | enable <key...> | disable <key...>]",
        "",
        "List or toggle optional platform capabilities on your account.",
        `Available keys: ${[...FEATURE_KEYS].join(", ")}`,
        "",
        "Examples:",
        "  atlantica features",
        "  atlantica features enable browser_rendering sandbox",
        "  atlantica features disable vision",
      ].join("\n") + "\n",
    );
    return;
  }

  const action = (positionals[0] || "list").toLowerCase();
  if (action === "list") {
    if (positionals.length > 1) {
      throw new CliError(`Unexpected argument '${positionals[1]}' for \`atlantica features list\`.`, { code: 2 });
    }
    const res = await getFeatures(ctx.runtime);
    if (ctx.json) {
      printJson(res);
      return;
    }
    const items = res?.data || [];
    for (const item of items) {
      const state = item.enabled ? "ON " : "OFF";
      const price = item.pricing?.unit === "included" ? "included" : `${item.pricing?.mad ?? 0} MAD ${item.pricing?.unit || ""}`;
      process.stdout.write(`${state}  ${String(item.key).padEnd(20)} ${String(item.name || "").padEnd(26)} ${price}\n`);
    }
    return;
  }

  if (action === "enable" || action === "disable") {
    const keys = positionals.slice(1).map((k) => k.trim()).filter(Boolean);
    if (keys.length === 0) {
      throw new CliError(`Provide at least one capability key to ${action}.`, { code: 2 });
    }
    const invalid = keys.filter((k) => !FEATURE_KEYS.has(k));
    if (invalid.length > 0) {
      throw new CliError(
        `Unknown capability key(s): ${invalid.join(", ")}. Expected one of: ${[...FEATURE_KEYS].join(", ")}.`,
        { code: 2 },
      );
    }
    const patch = {};
    for (const k of keys) patch[k] = action === "enable";
    const res = await updateFeatures(ctx.runtime, patch);
    if (ctx.json) {
      printJson(res);
      return;
    }
    process.stdout.write(`${action === "enable" ? "Enabled" : "Disabled"}: ${keys.join(", ")}\n`);
    return;
  }

  throw new CliError(`Unknown features subcommand '${action}'. Use list, enable, or disable.`, { code: 2 });
}

export async function cmdWeb(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      limit: { type: "string", default: "5" },
      language: { type: "string", default: "auto" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help || positionals.length === 0) {
    process.stdout.write(
      [
        "Usage: atlantica web <search <query> | fetch <url>> [options]",
        "",
        "Search the web or fetch a public URL as Markdown.",
        "",
        "Options:",
        "      --limit <1..20>     Number of search results (default: 5)",
        "      --language <code>   Search language hint (default: auto)",
        "      --json              Output JSON",
      ].join("\n") + "\n",
    );
    return;
  }

  const sub = positionals[0].toLowerCase();
  if (sub !== "search" && sub !== "fetch") {
    throw new CliError(`Unknown web subcommand '${sub}'. Use 'search' or 'fetch'.`, { code: 2 });
  }

  const rest = positionals.slice(1).join(" ").trim();
  if (!rest) throw new CliError(`Provide a ${sub === "fetch" ? "URL" : "query"}.`, { code: 2 });

  if (sub === "search") {
    const limit = Number(values.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
      throw new CliError("Invalid --limit value (expected an integer between 1 and 20).", { code: 2 });
    }
    const language = String(values.language || "auto").trim();
    if (!language) {
      throw new CliError("Invalid --language value (cannot be empty).", { code: 2 });
    }
    const data = await webSearch(ctx.runtime, { query: rest, limit, language });
    if (ctx.json) {
      printJson(data);
      return;
    }
    for (const r of data?.results || []) {
      process.stdout.write(`- ${r.title}\n  ${r.url}\n${r.snippet ? `  ${r.snippet}\n` : ""}`);
    }
    return;
  }

  const url = validateHttpUrl(rest);
  const data = await webFetch(ctx.runtime, { url });
  if (ctx.json) {
    printJson(data);
    return;
  }
  if (data?.title) process.stdout.write(`# ${data.title}\n\n`);
  process.stdout.write(`${data?.markdown || ""}\n`);
}

export async function cmdBrowse(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      mode: { type: "string", default: "markdown" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help || positionals.length === 0) {
    process.stdout.write(
      [
        "Usage: atlantica browse <url> [--mode markdown|content|screenshot|pdf|links]",
        "",
        "Render a JS web page using a managed headless browser.",
      ].join("\n") + "\n",
    );
    return;
  }

  const url = validateHttpUrl(positionals[0]);
  const mode = String(values.mode || "markdown").trim().toLowerCase();
  if (!BROWSE_MODES.has(mode)) {
    throw new CliError(
      `Invalid --mode '${values.mode}' (expected one of: ${[...BROWSE_MODES].join(", ")}).`,
      { code: 2 },
    );
  }

  const data = await browserRender(ctx.runtime, { url, mode });
  if (ctx.json) {
    printJson(data);
    return;
  }
  process.stdout.write(`${data?.result ?? data?.data_base64 ?? ""}\n`);
}

export async function cmdSandbox(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      runtime: { type: "string", short: "r", default: "bash" },
      timeout: { type: "string", default: "30" },
      network: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help || positionals.length === 0) {
    process.stdout.write(
      [
        "Usage: atlantica sandbox exec <command> [--runtime bash|python|node] [--timeout 30] [--network]",
        "",
        "Run code or shell commands inside an ephemeral isolated sandbox.",
      ].join("\n") + "\n",
    );
    return;
  }

  const sub = positionals[0].toLowerCase();
  if (sub !== "exec") {
    throw new CliError(`Unknown sandbox subcommand '${sub}'. Use 'exec'.`, { code: 2 });
  }

  const cmd = positionals.slice(1).join(" ").trim();
  if (!cmd) throw new CliError("Provide a command to execute in the sandbox.", { code: 2 });

  const runtime = String(values.runtime || "bash").trim().toLowerCase();
  if (!SANDBOX_RUNTIMES.has(runtime)) {
    throw new CliError(
      `Invalid --runtime '${values.runtime}' (expected one of: ${[...SANDBOX_RUNTIMES].join(", ")}).`,
      { code: 2 },
    );
  }

  const timeoutS = Number(values.timeout);
  if (!Number.isInteger(timeoutS) || timeoutS < 1 || timeoutS > 300) {
    throw new CliError("Invalid --timeout value (expected an integer between 1 and 300 seconds).", { code: 2 });
  }

  const data = await sandboxExec(ctx.runtime, {
    command: cmd,
    runtime,
    timeout_s: timeoutS,
    allow_network: Boolean(values.network),
  });
  const exitCode = typeof data?.exit_code === "number" ? data.exit_code : 0;
  if (ctx.json) {
    printJson(data);
    return exitCode;
  }
  if (data?.stdout) process.stdout.write(data.stdout);
  if (data?.stderr) process.stderr.write(data.stderr);
  return exitCode;
}
