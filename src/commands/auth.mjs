import readline from "node:readline";
import { parseArgs } from "node:util";
import { clearConfigKey, maskApiKey, writeConfig } from "../config.mjs";
import { CliError, fetchAccountViaMcp, fetchOpenAiModels, requireApiKey } from "../client.mjs";
import { formatMad, printJson } from "../format.mjs";

function promptSecret(promptText) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new CliError("Interactive login requires a TTY. Pass `--api-key <key>` or pipe via ATLANTICA_API_KEY."));
      return;
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
    let muted = false;
    const origWrite = rl._writeToOutput;
    rl._writeToOutput = function (str) {
      if (muted) return;
      origWrite.call(this, str);
    };
    process.stderr.write(promptText);
    muted = true;
    rl.question("", (answer) => {
      muted = false;
      process.stderr.write("\n");
      rl.close();
      resolve(answer.trim());
    });
  });
}

export async function cmdLogin(args, ctx) {
  const { values } = parseArgs({
    args,
    options: {
      "api-key": { type: "string", short: "k" },
      "no-verify": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica login [--api-key <key>] [--no-verify] [--json]",
        "",
        "Save your Atlantica API key to ~/.config/atlantica/config.json (0600).",
        "Create an API key at https://atlantica.ma/console.",
      ].join("\n") + "\n",
    );
    return;
  }

  let key = (values["api-key"] || ctx.globalApiKey || "").trim();
  if (!key) {
    process.stderr.write("Get an API key at https://atlantica.ma/console\n");
    key = await promptSecret("Atlantica API key (atl_live_...): ");
  }
  if (!key) throw new CliError("API key cannot be empty.", { code: 2 });

  const candidateRuntime = { ...ctx.runtime, apiKey: key, apiKeySource: "flag" };
  let account = null;
  if (!values["no-verify"]) {
    try {
      account = await fetchAccountViaMcp(candidateRuntime);
    } catch (err) {
      if (err instanceof CliError && err.status === 401) throw err;
      // Fallback for custom self-hosted base URLs: verify against /v1/models
      await fetchOpenAiModels(candidateRuntime);
    }
  }

  const savedPath = writeConfig({ apiKey: key });
  const payload = {
    saved: true,
    configFile: savedPath,
    key: maskApiKey(key),
    account: account
      ? {
          name: account.name ?? null,
          email: account.email ?? null,
          balanceMad: account.balanceMad ?? null,
        }
      : null,
  };

  if (ctx.json) {
    printJson(payload);
    return;
  }

  const { green, dim, bold } = ctx.style;
  process.stdout.write(`${green("Logged in.")} Saved key ${bold(payload.key)} to ${dim(savedPath)}\n`);
  if (account?.email) {
    process.stdout.write(
      `Account: ${bold(account.name || account.email)} (${account.email}) | Balance: ${green(formatMad(account.balanceMad))}\n`,
    );
  }
}

export async function cmdLogout(args, ctx) {
  const { values } = parseArgs({
    args,
    options: { help: { type: "boolean", short: "h", default: false } },
    allowPositionals: false,
  });

  if (values.help) {
    process.stdout.write("Usage: atlantica logout [--json]\n\nRemove the stored API key from local config.\n");
    return;
  }

  const removed = clearConfigKey();
  if (ctx.json) {
    printJson({ loggedOut: true, removed });
    return;
  }
  process.stdout.write(
    removed
      ? `${ctx.style.green("Logged out.")} Removed saved API key from ${ctx.runtime.configFile}\n`
      : "No saved API key found in local config.\n",
  );
}

export async function cmdWhoami(args, ctx) {
  const { values } = parseArgs({
    args,
    options: { help: { type: "boolean", short: "h", default: false } },
    allowPositionals: false,
  });

  if (values.help) {
    process.stdout.write(
      "Usage: atlantica whoami [--json]\n\nShow active Atlantica account, MAD credit balance, and key source.\n",
    );
    return;
  }

  requireApiKey(ctx.runtime);
  let account = null;
  let verifiedVia = "mcp";
  try {
    account = await fetchAccountViaMcp(ctx.runtime);
  } catch (err) {
    if (err instanceof CliError && err.status === 401) throw err;
    await fetchOpenAiModels(ctx.runtime);
    verifiedVia = "api";
  }

  const payload = {
    authenticated: true,
    verifiedVia,
    key: maskApiKey(ctx.runtime.apiKey),
    keySource: ctx.runtime.apiKeySource,
    baseUrl: ctx.runtime.baseUrl,
    account,
  };

  if (ctx.json) {
    printJson(payload);
    return;
  }

  const { bold, green, dim } = ctx.style;
  if (account) {
    process.stdout.write(`Name:      ${bold(account.name || "(not set)")}\n`);
    process.stdout.write(`Email:     ${account.email || "(unknown)"}\n`);
    process.stdout.write(`Balance:   ${green(formatMad(account.balanceMad))}\n`);
    if (account.purchasedMad !== undefined || account.spentMad !== undefined) {
      process.stdout.write(
        `Credits:   purchased ${formatMad(account.purchasedMad)} | spent ${formatMad(account.spentMad)}\n`,
      );
    }
  } else {
    process.stdout.write(`Status:    ${green("Authenticated")} (verified against ${ctx.runtime.baseUrl})\n`);
  }
  process.stdout.write(`API Key:   ${payload.key} ${dim(`(from ${payload.keySource})`)}\n`);
  process.stdout.write(`Base URL:  ${payload.baseUrl}\n`);
}
