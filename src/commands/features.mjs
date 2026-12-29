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
        "List or toggle Cloudflare and Modal capabilities on your account.",
        "Available keys: rag, web_search, web_fetch, browser_rendering, doc_convert, embeddings, vision, sandbox",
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
    const res = await getFeatures(ctx.runtime);
    if (ctx.json) {
      printJson(res);
      return;
    }
    const items = res?.data || [];
    for (const item of items) {
      const state = item.enabled ? "ON " : "OFF";
      const price = item.pricing?.unit === "included" ? "included" : `${item.pricing?.mad ?? 0} MAD ${item.pricing?.unit || ""}`;
      process.stdout.write(`${state}  ${String(item.key).padEnd(20)} ${String(item.provider).padEnd(11)} ${price}\n`);
    }
    return;
  }

  if (action === "enable" || action === "disable") {
    const keys = positionals.slice(1).map((k) => k.trim()).filter(Boolean);
    if (keys.length === 0) {
      throw new CliError(`Provide at least one capability key to ${action}.`, { code: 2 });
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
        "Search the web (self-hosted SearXNG) or fetch a public URL as Markdown.",
        "",
        "Options:",
        "      --limit <1..20>     Number of search results (default: 5)",
        "      --language <code >  Search language hint (default: auto)",
        "      --json              Output JSON",
      ].join("\n") + "\n",
    );
    return;
  }

  const sub = positionals[0].toLowerCase();
  const rest = positionals.slice(1).join(" ").trim();
  if (!rest) throw new CliError(`Provide a ${sub === "fetch" ? "URL" : "query"}.`, { code: 2 });

  if (sub === "search") {
    const data = await webSearch(ctx.runtime, { query: rest, limit: Number(values.limit) || 5, language: values.language });
    if (ctx.json) {
      printJson(data);
      return;
    }
    for (const r of data?.results || []) {
      process.stdout.write(`- ${r.title}\n  ${r.url}\n${r.snippet ? `  ${r.snippet}\n` : ""}`);
    }
    return;
  }

  if (sub === "fetch") {
    const data = await webFetch(ctx.runtime, { url: rest });
    if (ctx.json) {
      printJson(data);
      return;
    }
    if (data?.title) process.stdout.write(`# ${data.title}\n\n`);
    process.stdout.write(`${data?.markdown || ""}\n`);
    return;
  }

  throw new CliError(`Unknown web subcommand '${sub}'. Use 'search' or 'fetch'.`, { code: 2 });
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
        "Render a JS web page using Cloudflare Browser Rendering.",
      ].join("\n") + "\n",
    );
    return;
  }

  const data = await browserRender(ctx.runtime, { url: positionals[0], mode: values.mode });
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
        "Run code or shell commands inside an ephemeral isolated Modal Sandbox.",
      ].join("\n") + "\n",
    );
    return;
  }

  const sub = positionals[0].toLowerCase();
  const cmd = (sub === "exec" ? positionals.slice(1) : positionals).join(" ").trim();
  if (!cmd) throw new CliError("Provide a command to execute in the sandbox.", { code: 2 });

  const data = await sandboxExec(ctx.runtime, {
    command: cmd,
    runtime: values.runtime,
    timeout_s: Number(values.timeout) || 30,
    allow_network: Boolean(values.network),
  });
  if (ctx.json) {
    printJson(data);
    return;
  }
  if (data?.stdout) process.stdout.write(data.stdout);
  if (data?.stderr) process.stderr.write(data.stderr);
  if (typeof data?.exit_code === "number" && data.exit_code !== 0) {
    process.exitCode = data.exit_code;
  }
}
