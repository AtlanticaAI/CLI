import { parseArgs } from "node:util";
import { CliError, warmupModel } from "../client.mjs";
import { printJson } from "../format.mjs";

const CANONICAL_MODELS = [
  "atlantica-1.0",
  "atlantica-flash-1.0",
  "atlantica-asr-1.5",
  "atlantica-asr-1.0",
  "atlantica-tts-1.0",
];
const NATIVE_MODELS = [
  ...CANONICAL_MODELS,
  "atlantica-asrd-1.0",
  "atlantica-asrt-1.5",
  "atlantica-asrt-1.0",
  "atlantica-ttsd-1.0",
];

export async function cmdWarmup(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      all: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica warmup [model] [--all] [--json]",
        "",
        "Pre-warm a native Atlantica model container before latency-sensitive traffic.",
        `Valid models: ${NATIVE_MODELS.join(", ")} (default: atlantica-1.0).`,
        "",
        "Examples:",
        "  atlantica warmup",
        "  atlantica warmup atlantica-flash-1.0",
        "  atlantica warmup atlantica-asr-1.5",
        "  atlantica warmup atlantica-asr-1.0",
        "  atlantica warmup atlantica-tts-1.0",
        "  atlantica warmup --all",
      ].join("\n") + "\n",
    );
    return;
  }

  let targets;
  if (values.all) {
    targets = CANONICAL_MODELS;
  } else {
    const requested = (positionals[0] || "atlantica-1.0").trim();
    if (!NATIVE_MODELS.includes(requested)) {
      throw new CliError(
        `Model '${requested}' is not a native warmable model. Expected one of: ${NATIVE_MODELS.join(", ")}.`,
        { code: 2 },
      );
    }
    targets = [requested];
  }

  const results = await Promise.all(targets.map((m) => warmupModel(ctx.runtime, m)));

  if (ctx.json) {
    printJson(targets.length === 1 ? results[0] : { results });
    return;
  }

  const { green, yellow, bold } = ctx.style;
  for (const r of results) {
    const ready = r.httpStatus === 200 || r.status === "ready";
    const badge = ready ? green("ready") : yellow(r.status || "warming_up");
    process.stdout.write(`${bold(r.model)}: ${badge} (HTTP ${r.httpStatus})\n`);
  }
}
