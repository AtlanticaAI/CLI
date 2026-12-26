import readline from "node:readline";
import { parseArgs } from "node:util";
import { clearConfigKey, maskApiKey, writeConfig } from "../config.mjs";
import { CliError, assertCleanApiKey, fetchAccountViaMcp, fetchOpenAiModels, requireApiKey } from "../client.mjs";
import { formatMad, printJson, readStdinText } from "../format.mjs";

function promptSecret(promptText) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(
        new CliError(
          "Interactive login requires a TTY. Pass `--api-key <key>`, `--api-key-stdin`, or set ATLANTICA_API_KEY.",
          { code: 2 },
        ),
      );
      return;
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stderr });
    let muted = false;
    const origWrite = rl._writeToOutput;
    rl._writeToOutput = function (str) {
      if (muted) return;
      origWrite.call(this, str);
    };
    rl.on("SIGINT", () => {
      muted = false;
      process.stderr.write("\n");
      rl.close();
      reject(new CliError("Cancelled.", { code: 130 }));
    });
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

function readAccountCredits(account) {
  const credits = account?.credits ?? {};
  return {
    balanceMad: credits.balanceMad ?? account?.balanceMad ?? null,
    purchasedMad: credits.totalPurchasedMad ?? account?.purchasedMad,
    spentMad: credits.totalSpentMad ?? account?.spentMad,
    gift: credits.gift ?? null,
  };
}

export async function cmdLogin(args, ctx) {
  const { values } = parseArgs({
    args,
    options: {
      "api-key": { type: "string", short: "k" },
      "api-key-stdin": { type: "boolean", default: false },
      "no-verify": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica login [--api-key <key> | --api-key-stdin] [--no-verify] [--json]",
        "",
        "Save your Atlantica API key to ~/.config/atlantica/config.json (0600).",
        "Reads --api-key, --api-key-stdin (or piped stdin), or ATLANTICA_API_KEY when non-interactive.",
        "Create an API key at https://atlantica.ma/console.",
      ].join("\n") + "\n",
    );
    return;
  }

  let key = (values["api-key"] || ctx.globalApiKey || "").trim();
  if (!key && values["api-key-stdin"]) {
    key = (await readStdinText()).trim();
  }
  if (!key && !process.stdin.isTTY) {
    key = (await readStdinText()).trim() || (process.env.ATLANTICA_API_KEY || "").trim();
  }
  if (!key && process.env.ATLANTICA_API_KEY) {
    key = process.env.ATLANTICA_API_KEY.trim();
  }
  if (!key) {
    process.stderr.write("Get an API key at https://atlantica.ma/console\n");
    key = await promptSecret("Atlantica API key (atl_live_...): ");
  }
  if (!key) throw new CliError("API key cannot be empty.", { code: 2 });
  assertCleanApiKey(key);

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
  const acctCredits = account ? readAccountCredits(account) : null;
  const payload = {
    saved: true,
    configFile: savedPath,
    key: maskApiKey(key),
    account: account
      ? {
          name: account.name ?? null,
          email: account.email ?? null,
          balanceMad: acctCredits.balanceMad,
          gift: acctCredits.gift,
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
      `Account: ${bold(account.name || account.email)} (${account.email}) | Balance: ${green(formatMad(acctCredits.balanceMad))}\n`,
    );
    if (acctCredits.gift?.balanceMad > 0) {
      process.stdout.write(
        `Gift:    ${formatMad(acctCredits.gift.balanceMad)}${acctCredits.gift.expiresAt ? ` (expires ${acctCredits.gift.expiresAt})` : ""}\n`,
      );
    }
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

  const acctCredits = account ? readAccountCredits(account) : null;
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
    process.stdout.write(`Balance:   ${green(formatMad(acctCredits.balanceMad))}\n`);
    if (acctCredits.purchasedMad !== undefined || acctCredits.spentMad !== undefined) {
      process.stdout.write(
        `Credits:   purchased ${formatMad(acctCredits.purchasedMad)} | spent ${formatMad(acctCredits.spentMad)}\n`,
      );
    }
    if (acctCredits.gift?.balanceMad > 0) {
      process.stdout.write(
        `Gift:      ${formatMad(acctCredits.gift.balanceMad)}${acctCredits.gift.expiresAt ? ` (expires ${acctCredits.gift.expiresAt})` : ""}\n`,
      );
    }
  } else {
    process.stdout.write(`Status:    ${green("Authenticated")} (verified against ${ctx.runtime.baseUrl})\n`);
  }
  process.stdout.write(`API Key:   ${payload.key} ${dim(`(from ${payload.keySource})`)}\n`);
  process.stdout.write(`Base URL:  ${payload.baseUrl}\n`);
}
