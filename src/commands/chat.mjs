import { parseArgs } from "node:util";
import { CliError, createChatCompletion } from "../client.mjs";
import { printJson, readStdinText } from "../format.mjs";

export async function cmdChat(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      model: { type: "string", short: "m", default: "atlantica-1.0" },
      system: { type: "string", short: "s" },
      "max-tokens": { type: "string" },
      temp: { type: "string" },
      "no-rag": { type: "boolean", default: false },
      citations: { type: "boolean", default: false },
      review: { type: "string" },
      "cold-start": { type: "string" },
      stream: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica chat [prompt] [options]",
        "",
        "Send a prompt (positional or via stdin) to Atlantica 1.0 or any Router model.",
        "",
        "Options:",
        "  -m, --model <id>              Model ID (default: atlantica-1.0)",
        "  -s, --system <text>           Optional system instructions",
        "      --max-tokens <n>          Maximum completion tokens",
        "      --temp <0..2>             Sampling temperature",
        "      --no-rag                  Disable Moroccan RAG source retrieval",
        "      --citations               Request and print structured Moroccan citations",
        "      --review <review|direct>  Sovereign review mode for routed models",
        "      --cold-start <mode>       Cold start mode: wait (default), fallback, status",
        "      --stream                  Stream tokens as they arrive",
        "      --json                    Output structured JSON",
        "",
        "Examples:",
        '  atlantica chat "Chno kaygol lfasl 5 men dostour 2011?" --citations',
        '  echo "Explain this in Darija" | atlantica chat --model deepseek/deepseek-v4.1-flash-1214 --stream',
      ].join("\n") + "\n",
    );
    return;
  }

  let prompt = positionals.join(" ").trim();
  if (!prompt) {
    prompt = (await readStdinText()).trim();
  }
  if (!prompt) {
    throw new CliError("Provide a prompt argument or pipe text via stdin.", { code: 2 });
  }

  const messages = [];
  if (values.system) messages.push({ role: "system", content: values.system });
  messages.push({ role: "user", content: prompt });

  if (values.stream && ctx.json) {
    throw new CliError("Cannot combine --stream with --json. Omit --stream for JSON output.", { code: 2 });
  }

  const payload = {
    model: values.model,
    messages,
    use_rag: !values["no-rag"],
    return_citations: Boolean(values.citations || ctx.json),
    stream: Boolean(values.stream),
  };

  if (values["max-tokens"] !== undefined) {
    const n = Number(values["max-tokens"]);
    if (!Number.isInteger(n) || n < 1) throw new CliError("Invalid --max-tokens value.", { code: 2 });
    payload.max_tokens = n;
  }
  if (values.temp !== undefined) {
    const t = Number(values.temp);
    if (!Number.isFinite(t) || t < 0 || t > 2) throw new CliError("Invalid --temp value (expected 0..2).", { code: 2 });
    payload.temperature = t;
  }
  if (values.review) {
    if (!["review", "direct"].includes(values.review)) {
      throw new CliError("Invalid --review value (expected 'review' or 'direct').", { code: 2 });
    }
    payload.sovereign_review_mode = values.review;
  }
  if (values["cold-start"]) {
    if (!["wait", "fallback", "status"].includes(values["cold-start"])) {
      throw new CliError("Invalid --cold-start value (expected 'wait', 'fallback', or 'status').", { code: 2 });
    }
    payload.cold_start_mode = values["cold-start"];
  }

  let streamedAny = false;
  let result;
  try {
    result = await createChatCompletion(ctx.runtime, payload, {
      onDelta: payload.stream
        ? (delta) => {
            streamedAny = true;
            process.stdout.write(delta);
          }
        : null,
    });
  } catch (err) {
    // Keep the error message off the partial answer's last line
    if (streamedAny) process.stdout.write("\n");
    throw err;
  }
  const { data, meta } = result;

  const reply = data?.choices?.[0]?.message?.content ?? "";
  const citations = Array.isArray(data?.citations)
    ? data.citations
    : Array.isArray(meta.citationsHeader)
      ? meta.citationsHeader
      : [];

  if (ctx.json) {
    printJson({
      model: data?.model || values.model,
      reply,
      finishReason: data?.choices?.[0]?.finish_reason ?? null,
      usage: data?.usage ?? null,
      citations,
      route: meta.route,
      routedModel: meta.routedModel,
      routeMode: meta.routeMode,
      backend: meta.backend,
      zdr: meta.zdr,
      sovereignReview: meta.sovereignReview,
      ragPassages: meta.ragPassages,
    });
    return;
  }

  if (payload.stream) {
    if (streamedAny && !reply.endsWith("\n")) process.stdout.write("\n");
  } else {
    process.stdout.write(reply + (reply.endsWith("\n") ? "" : "\n"));
  }

  if (meta.routedModel && meta.routedModel !== values.model) {
    process.stderr.write(
      ctx.style.dim(`Routed to: ${meta.routedModel}${meta.routeMode ? ` (${meta.routeMode})` : ""}\n`),
    );
  }

  if (values.citations && citations.length > 0) {
    const { dim, cyan } = ctx.style;
    process.stderr.write("\n" + dim("Citations:") + "\n");
    for (const c of citations) {
      const label = typeof c === "string" ? c : c.title || c.source || c.id || JSON.stringify(c);
      const url = typeof c === "object" && c?.url ? ` (${c.url})` : "";
      process.stderr.write(`  - ${cyan(label)}${dim(url)}\n`);
    }
  }
}
