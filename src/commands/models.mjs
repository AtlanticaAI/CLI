import { parseArgs } from "node:util";
import { CliError, estimateModelCost, fetchCatalog } from "../client.mjs";
import { formatMad, printJson, renderTable } from "../format.mjs";

function formatPriceCell(price) {
  if (!price) return "-";
  if (price.basis === "tokens") return `${price.in} / ${price.out} MAD per 1M`;
  if (price.basis === "minutes") return `${price.unit} MAD / 100 min`;
  if (price.basis === "chars") return `${price.unit} MAD / 100K chars`;
  return "-";
}

export async function cmdModels(args, ctx) {
  const { values } = parseArgs({
    args,
    options: {
      kind: { type: "string", short: "k" },
      lab: { type: "string", short: "l" },
      search: { type: "string", short: "s" },
      zdr: { type: "boolean", default: false },
      voices: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: false,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica models [options]",
        "",
        "List live Atlantica & Router models with MAD prices and ZDR flags.",
        "",
        "Options:",
        "  -k, --kind <chat|stt|tts>   Filter by model kind",
        "  -l, --lab <name>            Filter by lab (e.g. atlantica, openai, anthropic, elevenlabs)",
        "  -s, --search <query>        Search by model ID or name",
        "      --zdr                   Only show zero-data-retention models",
        "      --voices                Show TTS models and their available voices",
        "      --json                  Output raw JSON",
      ].join("\n") + "\n",
    );
    return;
  }

  const catalog = await fetchCatalog(ctx.runtime);
  let models = Array.isArray(catalog.models) ? catalog.models : [];

  const kindFilter = values.voices ? "tts" : values.kind?.toLowerCase();
  if (kindFilter) {
    if (!["chat", "stt", "tts"].includes(kindFilter)) {
      throw new CliError(`Invalid --kind '${kindFilter}'. Expected chat, stt, or tts.`, { code: 2 });
    }
    models = models.filter((m) => m.kind === kindFilter);
  }
  if (values.lab) {
    const lab = values.lab.toLowerCase();
    models = models.filter((m) => String(m.lab || "").toLowerCase() === lab);
  }
  if (values.zdr) {
    models = models.filter((m) => Boolean(m.zdr));
  }
  if (values.search) {
    const q = values.search.toLowerCase();
    models = models.filter(
      (m) =>
        String(m.id || "").toLowerCase().includes(q) ||
        String(m.name || "").toLowerCase().includes(q) ||
        String(m.lab || "").toLowerCase().includes(q),
    );
  }

  if (ctx.json) {
    printJson({
      updatedAt: catalog.updatedAt || null,
      count: models.length,
      models,
    });
    return;
  }

  if (models.length === 0) {
    process.stdout.write("No models matched your filters.\n");
    return;
  }

  const { green, yellow, dim } = ctx.style;
  if (values.voices) {
    const rows = models.map((m) => [
      m.id,
      m.provider,
      formatPriceCell(m.price),
      m.zdr ? green("ZDR") : yellow("standard"),
      Array.isArray(m.voices) && m.voices.length
        ? m.voices.map((v) => v.name || v.id).join(", ")
        : "-",
    ]);
    process.stdout.write(renderTable(["MODEL", "PROVIDER", "PRICE (MAD)", "RETENTION", "VOICES"], rows) + "\n");
  } else {
    const rows = models.map((m) => [
      m.id,
      m.kind,
      m.lab,
      formatPriceCell(m.price),
      m.zdr ? green("ZDR") : yellow("standard"),
    ]);
    process.stdout.write(renderTable(["MODEL", "KIND", "LAB", "PRICE (MAD)", "RETENTION"], rows) + "\n");
  }
  process.stdout.write(
    dim(`\n${models.length} model(s) | Updated: ${catalog.updatedAt || "live"}\n`),
  );
}

function parseNonNegNumber(val, flag) {
  if (val === undefined) return 0;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) {
    throw new CliError(`Invalid value for ${flag}: '${val}' (expected a non-negative number).`, { code: 2 });
  }
  return n;
}

export async function cmdEstimate(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      in: { type: "string" },
      out: { type: "string" },
      seconds: { type: "string", short: "s" },
      chars: { type: "string", short: "c" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica estimate <model> [options]",
        "",
        "Estimate API cost in Moroccan Dirhams (MAD) from live catalogue prices.",
        "",
        "Options:",
        "      --in <tokens>       Input tokens (for chat models)",
        "      --out <tokens>      Output tokens (for chat models)",
        "  -s, --seconds <sec>     Audio duration in seconds (for STT; 10s min on native/ElevenLabs)",
        "  -c, --chars <count>     Character count (for TTS models)",
        "      --json              Output JSON",
        "",
        "Examples:",
        "  atlantica estimate atlantica-1.0 --in 100000 --out 50000",
        "  atlantica estimate atlantica-asr-1.0 --seconds 90",
        "  atlantica estimate atlantica-tts-1.0 --chars 1000",
      ].join("\n") + "\n",
    );
    return;
  }

  if (positionals.length === 0) {
    throw new CliError("Missing model ID. Usage: atlantica estimate <model> [options]", { code: 2 });
  }

  const modelId = positionals[0].trim();
  const catalog = await fetchCatalog(ctx.runtime);
  const spec = (catalog.models || []).find((m) => m.id === modelId);
  if (!spec) {
    throw new CliError(
      `Model '${modelId}' not found in the Atlantica catalogue. Run \`atlantica models\` to list available IDs.`,
      { code: 2 },
    );
  }

  const basis = spec.price?.basis;
  if (basis === "tokens" && (values.seconds !== undefined || values.chars !== undefined)) {
    throw new CliError(
      `Model '${modelId}' is priced by tokens; use --in and --out instead of --seconds or --chars.`,
      { code: 2 },
    );
  }
  if (basis === "minutes" && (values.in !== undefined || values.out !== undefined || values.chars !== undefined)) {
    throw new CliError(
      `Model '${modelId}' is priced by audio duration; use --seconds instead of --in, --out, or --chars.`,
      { code: 2 },
    );
  }
  if (basis === "chars" && (values.in !== undefined || values.out !== undefined || values.seconds !== undefined)) {
    throw new CliError(
      `Model '${modelId}' is priced by characters; use --chars instead of --in, --out, or --seconds.`,
      { code: 2 },
    );
  }

  const est = estimateModelCost(spec, {
    inputTokens: parseNonNegNumber(values.in, "--in"),
    outputTokens: parseNonNegNumber(values.out, "--out"),
    audioSeconds: parseNonNegNumber(values.seconds, "--seconds"),
    characters: parseNonNegNumber(values.chars, "--chars"),
  });

  if (ctx.json) {
    printJson(est);
    return;
  }

  const { bold, green, yellow, dim } = ctx.style;
  process.stdout.write(`Model:      ${bold(est.model)} (${est.kind}, ${est.provider})\n`);
  process.stdout.write(`Retention:  ${est.zeroDataRetention ? green("Zero data retention") : yellow("Standard retention")}\n`);
  process.stdout.write(`Estimated:  ${bold(green(formatMad(est.estimatedMad)))}\n`);
  if (est.breakdown.basis === "tokens") {
    process.stdout.write(
      dim(
        `Rates:      ${est.breakdown.inputMadPer1M} MAD / 1M in, ${est.breakdown.outputMadPer1M} MAD / 1M out (${est.breakdown.inputTokens} in, ${est.breakdown.outputTokens} out)\n`,
      ),
    );
  } else if (est.breakdown.basis === "minutes") {
    process.stdout.write(
      dim(
        `Rates:      ${est.breakdown.madPer100Min} MAD / 100 min (${est.breakdown.audioSeconds}s input -> ${est.breakdown.billedSeconds}s billed, min ${est.breakdown.minBillableSeconds}s)\n`,
      ),
    );
  } else if (est.breakdown.basis === "chars") {
    process.stdout.write(
      dim(`Rates:      ${est.breakdown.madPer100KChars} MAD / 100K chars (${est.breakdown.characters} chars)\n`),
    );
  }
}
