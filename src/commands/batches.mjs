import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  CliError,
  cancelBatch,
  createBatch,
  deleteBatch,
  getBatch,
  getBatchResults,
  listBatches,
} from "../client.mjs";
import { printJson, renderTable } from "../format.mjs";

function printBatchHelp() {
  process.stdout.write(
    [
      "Usage: atlantica batch <subcommand> [options]",
      "",
      "Manage async OpenRouter-backed batch jobs (50% off sync pricing).",
      "",
      "Subcommands:",
      "  submit <file> --model <id>  Submit a JSONL or JSON batch request file",
      "                              [--endpoint /v1/chat/completions] [--window 24h]",
      "  list                        List batch jobs [--limit <n>] [--status <status>]",
      "  get <batch-id>              Show status and usage for a batch job",
      "  results <batch-id>          Fetch all batch results (JSONL) [-o <output-file>]",
      "                              [--limit <results-per-page>] [--after <result-id>]",
      "  cancel <batch-id>           Cancel a pending or in-progress batch job",
      "  delete <batch-id>           Delete a terminal batch job record",
      "",
      "Examples:",
      "  atlantica batch submit prompts.jsonl --model anthropic/claude-sonnet-5.5",
      "  atlantica batch list --limit 10",
      "  atlantica batch results batch_abc123 -o out.jsonl",
    ].join("\n") + "\n",
  );
}

function parseLimit(value) {
  if (value === undefined) return undefined;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1) throw new CliError("Invalid --limit value.", { code: 2 });
  return limit;
}

function loadBatchRequests(filePath) {
  const resolved = path.resolve(filePath);
  let raw;
  try {
    raw = fs.readFileSync(resolved, "utf8");
  } catch {
    throw new CliError(`Batch input file not found: ${filePath}`, { code: 2 });
  }
  const trimmed = raw.trim();
  if (!trimmed) throw new CliError(`Batch input file is empty: ${filePath}`, { code: 2 });

  if (trimmed.startsWith("[")) {
    let arr;
    try {
      arr = JSON.parse(trimmed);
    } catch {
      throw new CliError("Invalid JSON array in batch input file.", { code: 2 });
    }
    if (!Array.isArray(arr) || arr.length === 0) {
      throw new CliError("Batch input JSON array must be non-empty.", { code: 2 });
    }
    return arr;
  }

  if (trimmed.startsWith("{") && !trimmed.includes("\n")) {
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      throw new CliError("Invalid JSON in batch input file.", { code: 2 });
    }
    if (Array.isArray(obj.requests)) return obj.requests;
    return [obj];
  }

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const requests = lines.map((line, i) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new CliError(`Invalid JSONL on line ${i + 1} of ${filePath}.`, { code: 2 });
    }
  });
  if (requests.length === 0) throw new CliError("No requests found in batch input file.", { code: 2 });
  return requests;
}

export async function cmdBatch(args, ctx) {
  const sub = args[0];
  if (!sub || sub === "-h" || sub === "--help") {
    printBatchHelp();
    return;
  }

  const rest = args.slice(1);
  if (sub === "submit") {
    const { values, positionals } = parseArgs({
      args: rest,
      options: {
        model: { type: "string", short: "m" },
        endpoint: { type: "string", default: "/v1/chat/completions" },
        window: { type: "string" },
        help: { type: "boolean", short: "h", default: false },
      },
      allowPositionals: true,
    });
    if (values.help) {
      printBatchHelp();
      return;
    }
    if (!positionals[0]) {
      throw new CliError("Missing input file. Usage: atlantica batch submit <file> --model <id>", { code: 2 });
    }
    if (!values.model) {
      throw new CliError("Missing --model <id> for batch submit.", { code: 2 });
    }
    const requests = loadBatchRequests(positionals[0]);
    const data = await createBatch(ctx.runtime, {
      model: values.model,
      endpoint: values.endpoint,
      completionWindow: values.window,
      requests,
    });
    if (ctx.json) {
      printJson(data);
      return;
    }
    const { green, bold } = ctx.style;
    process.stdout.write(`${green("Submitted")} batch ${bold(data.id || "(unknown)")} (${data.status || "validating"}, ${requests.length} request(s))\n`);
    return;
  }

  if (sub === "list") {
    const { values } = parseArgs({
      args: rest,
      options: {
        limit: { type: "string", short: "n" },
        status: { type: "string", short: "s" },
        help: { type: "boolean", short: "h", default: false },
      },
      allowPositionals: false,
    });
    if (values.help) {
      printBatchHelp();
      return;
    }
    const data = await listBatches(ctx.runtime, { limit: parseLimit(values.limit), status: values.status });
    if (ctx.json) {
      printJson(data);
      return;
    }
    const rowsData = Array.isArray(data.data) ? data.data : Array.isArray(data.batches) ? data.batches : [];
    if (rowsData.length === 0) {
      process.stdout.write("No batch jobs found.\n");
      return;
    }
    const rows = rowsData.map((b) => [
      b.id || "-",
      b.model || "-",
      b.status || "-",
      String(b.request_count ?? b.request_counts?.total ?? "-"),
      b.created_at || "-",
    ]);
    process.stdout.write(renderTable(["ID", "MODEL", "STATUS", "REQUESTS", "CREATED"], rows) + "\n");
    return;
  }

  if (sub === "get") {
    const batchId = rest[0];
    if (!batchId || batchId === "-h" || batchId === "--help") {
      if (batchId) {
        printBatchHelp();
        return;
      }
      throw new CliError("Missing batch ID. Usage: atlantica batch get <batch-id>", { code: 2 });
    }
    const data = await getBatch(ctx.runtime, batchId);
    if (ctx.json) {
      printJson(data);
      return;
    }
    const { bold } = ctx.style;
    process.stdout.write(`ID:       ${bold(data.id || batchId)}\n`);
    process.stdout.write(`Model:    ${data.model || "-"}\n`);
    process.stdout.write(`Status:   ${data.status || "-"}\n`);
    if (data.request_counts) {
      process.stdout.write(
        `Requests: ${data.request_counts.completed ?? 0}/${data.request_counts.total ?? 0} completed (${data.request_counts.failed ?? 0} failed)\n`,
      );
    }
    return;
  }

  if (sub === "results") {
    const { values, positionals } = parseArgs({
      args: rest,
      options: {
        output: { type: "string", short: "o" },
        limit: { type: "string", short: "n" },
        after: { type: "string" },
        help: { type: "boolean", short: "h", default: false },
      },
      allowPositionals: true,
    });
    if (values.help) {
      printBatchHelp();
      return;
    }
    const batchId = positionals[0];
    if (!batchId) {
      throw new CliError("Missing batch ID. Usage: atlantica batch results <batch-id> [-o <file>]", { code: 2 });
    }
    const result = await getBatchResults(ctx.runtime, batchId, {
      limit: parseLimit(values.limit),
      after: values.after,
    });
    if (values.output) {
      const outPath = path.resolve(values.output);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, result.raw, "utf8");
      if (ctx.json) {
        printJson({ id: batchId, output: outPath, bytes: Buffer.byteLength(result.raw, "utf8") });
      } else {
        process.stdout.write(`${ctx.style.green("Saved")} ${ctx.style.bold(values.output)}\n`);
      }
      return;
    }
    if (ctx.json) {
      printJson({ id: batchId, results: result.items });
      return;
    }
    process.stdout.write(result.raw + (result.raw.endsWith("\n") ? "" : "\n"));
    return;
  }

  if (sub === "cancel") {
    const batchId = rest[0];
    if (!batchId || batchId === "-h" || batchId === "--help") {
      if (batchId) {
        printBatchHelp();
        return;
      }
      throw new CliError("Missing batch ID. Usage: atlantica batch cancel <batch-id>", { code: 2 });
    }
    const data = await cancelBatch(ctx.runtime, batchId);
    if (ctx.json) {
      printJson(data);
      return;
    }
    process.stdout.write(`Cancelled batch ${ctx.style.bold(data.id || batchId)} (${data.status || "cancelling"})\n`);
    return;
  }

  if (sub === "delete") {
    const batchId = rest[0];
    if (!batchId || batchId === "-h" || batchId === "--help") {
      if (batchId) {
        printBatchHelp();
        return;
      }
      throw new CliError("Missing batch ID. Usage: atlantica batch delete <batch-id>", { code: 2 });
    }
    const data = await deleteBatch(ctx.runtime, batchId);
    if (ctx.json) {
      printJson(data);
      return;
    }
    process.stdout.write(`Deleted batch ${ctx.style.bold(data.id || batchId)}\n`);
    return;
  }

  throw new CliError(`Unknown batch subcommand '${sub}'. Run \`atlantica batch --help\`.`, { code: 2 });
}
