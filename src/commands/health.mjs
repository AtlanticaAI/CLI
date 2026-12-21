import { parseArgs } from "node:util";
import { fetchHealth } from "../client.mjs";
import { printJson } from "../format.mjs";

export async function cmdHealth(args, ctx) {
  const { values } = parseArgs({
    args,
    options: { help: { type: "boolean", short: "h", default: false } },
    allowPositionals: false,
  });

  if (values.help) {
    process.stdout.write(
      "Usage: atlantica health [--json]\n\nCheck live status of api.atlantica.ma (native models, ASR, TTS, Router, Batch, retention).\n",
    );
    return;
  }

  const data = await fetchHealth(ctx.runtime);
  if (ctx.json) {
    printJson({ baseUrl: ctx.runtime.baseUrl, ...data });
    return;
  }

  const { green, red, bold, dim } = ctx.style;
  const ok = data.status === "ok";
  process.stdout.write(`Status:      ${ok ? green("ok") : red(String(data.status || "error"))} ${dim(`(${ctx.runtime.apiOrigin}/health)`)}\n`);
  if (data.release) process.stdout.write(`Release:     ${bold(data.release)}\n`);
  if (data.models) {
    process.stdout.write(
      `Native:      chat=${data.models.chat || "-"}, asrd=${data.models.asrd || "-"}, asrt=${data.models.asrt || "-"}, ttsd=${data.models.ttsd || "-"}\n`,
    );
  }
  if (data.asr_configured) {
    process.stdout.write(
      `ASR Ready:   ASRD=${data.asr_configured.asrd ? green("yes") : red("no")}, ASRT=${data.asr_configured.asrt ? green("yes") : red("no")}\n`,
    );
  }
  if (data.tts_configured) {
    process.stdout.write(
      `TTS Ready:   TTSD=${data.tts_configured.ttsd ? green("yes") : red("no")}\n`,
    );
  }
  const feePct = Number(data.router_fee_pct || 0);
  const feeSuffix = feePct > 0 ? ` (+${feePct}%)` : "";
  process.stdout.write(
    `Router:      ${data.router_configured ? green("enabled") : red("disabled")}${feeSuffix}\n`,
  );
  if (data.batch_configured !== undefined) {
    process.stdout.write(`Batch API:   ${data.batch_configured ? green("enabled") : red("disabled")}\n`);
  }
  if (data.router_auto) {
    const autoList = Array.isArray(data.router_auto.models) ? data.router_auto.models.join(", ") : "enabled";
    process.stdout.write(`Router Auto: ${autoList}\n`);
  }
  process.stdout.write(`Native ZDR:  ${data.zdr_enforced ? green("enforced") : "standard"}\n`);
  process.stdout.write(`Router Ret.: ${data.router_retention || "standard"}\n`);
  if (data.cold_start_mode) process.stdout.write(`Cold start:  ${data.cold_start_mode}\n`);
}
