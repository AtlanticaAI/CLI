import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { CliError, synthesizeSpeech, transcribeAudioFile } from "../client.mjs";
import { printJson, readStdinText } from "../format.mjs";

export async function cmdTranscribe(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      model: { type: "string", short: "m", default: "atlantica-asrd-1.0" },
      script: { type: "string" },
      dialect: { type: "string" },
      diarize: { type: "boolean", default: false },
      format: { type: "string", short: "f", default: "json" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help || positionals.length === 0) {
    process.stdout.write(
      [
        "Usage: atlantica transcribe <audio-file> [options]",
        "",
        "Transcribe a local audio file (up to 25 MB: wav, mp3, ogg, m4a, webm, flac).",
        "",
        "Options:",
        "  -m, --model <id>            STT model (default: atlantica-asrd-1.0)",
        "                              Also: atlantica-asrt-1.0, scribe_v3, or OpenRouter STT IDs",
        "      --script <script>       ASRT output script: latin, tifinagh, arabic",
        "      --dialect <code|auto>   ASRT dialect hint: auto, shi, rif, tzm, zgh",
        "      --diarize               Label speakers (Scribe v3)",
        "  -f, --format <fmt>          json (default), verbose_json (3 scripts for ASRT), text",
        "      --json                  Output structured JSON",
        "",
        "Examples:",
        "  atlantica transcribe voice-note.m4a",
        "  atlantica transcribe tamazight.wav --model atlantica-asrt-1.0 --format verbose_json",
      ].join("\n") + "\n",
    );
    return;
  }

  if (values.script && !["latin", "tifinagh", "arabic"].includes(values.script)) {
    throw new CliError("Invalid --script (expected latin, tifinagh, or arabic).", { code: 2 });
  }
  if (values.dialect && !["auto", "shi", "rif", "tzm", "zgh"].includes(values.dialect)) {
    throw new CliError("Invalid --dialect (expected auto, shi, rif, tzm, or zgh).", { code: 2 });
  }
  if (!["json", "verbose_json", "text"].includes(values.format)) {
    throw new CliError("Invalid --format (expected json, verbose_json, or text).", { code: 2 });
  }

  const filePath = positionals[0];
  const { data, meta } = await transcribeAudioFile(ctx.runtime, filePath, {
    model: values.model,
    script: values.script,
    dialect: values.dialect,
    diarize: values.diarize,
    responseFormat: values.format,
  });

  if (ctx.json) {
    printJson({
      model: values.model,
      file: path.basename(filePath),
      ...data,
      route: meta.route,
      zdr: meta.zdr,
    });
    return;
  }

  if (values.format === "verbose_json" && data.scripts && typeof data.scripts === "object") {
    const { bold } = ctx.style;
    if (data.scripts.tifinagh) process.stdout.write(`${bold("Tifinagh:")} ${data.scripts.tifinagh}\n`);
    if (data.scripts.latin) process.stdout.write(`${bold("Latin:")}    ${data.scripts.latin}\n`);
    if (data.scripts.arabic) process.stdout.write(`${bold("Arabic:")}   ${data.scripts.arabic}\n`);
    return;
  }

  const text = data.text ?? "";
  process.stdout.write(text + (text.endsWith("\n") ? "" : "\n"));
}

export async function cmdSpeak(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      model: { type: "string", short: "m", default: "eleven_v4" },
      voice: { type: "string", short: "V", default: "Sarah" },
      output: { type: "string", short: "o", default: "speech.mp3" },
      speed: { type: "string" },
      instructions: { type: "string" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica speak [text] [options]",
        "",
        "Synthesize speech (MP3) from Darija, Arabic, or French text (positional or stdin).",
        "",
        "Options:",
        "  -m, --model <id>            TTS model (default: eleven_v4; also eleven_v4_turbo, OpenRouter TTS)",
        "  -V, --voice <name|id>       Voice name or ID (default: Sarah; also Adam, Rachel, Antoni, Josh, Elli)",
        "  -o, --output <path|->       Output MP3 path (default: speech.mp3; use '-' for stdout)",
        "      --speed <n>             Optional playback speed (OpenRouter TTS)",
        "      --instructions <text>   Optional delivery instructions (OpenRouter TTS)",
        "      --json                  Write file and output metadata as JSON",
        "",
        "Examples:",
        '  atlantica speak "مرحبا بيكم في أتلانتيكا" -o welcome.mp3',
        '  echo "Salam, labas?" | atlantica speak --voice Adam -o greeting.mp3',
      ].join("\n") + "\n",
    );
    return;
  }

  let input = positionals.join(" ").trim();
  if (!input) {
    input = (await readStdinText()).trim();
  }
  if (!input) {
    throw new CliError("Provide text to synthesize or pipe text via stdin.", { code: 2 });
  }

  let speed;
  if (values.speed !== undefined) {
    speed = Number(values.speed);
    if (!Number.isFinite(speed) || speed <= 0) {
      throw new CliError("Invalid --speed value.", { code: 2 });
    }
  }

  const { audio, contentType, meta } = await synthesizeSpeech(ctx.runtime, {
    input,
    model: values.model,
    voice: values.voice,
    speed,
    instructions: values.instructions,
  });

  if (values.output === "-") {
    if (ctx.json) {
      throw new CliError("Cannot combine --output - with --json.", { code: 2 });
    }
    process.stdout.write(audio);
    return;
  }

  const outPath = path.resolve(values.output);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, audio);

  const summary = {
    output: outPath,
    bytes: audio.length,
    contentType,
    model: values.model,
    voice: values.voice,
    characters: input.length,
    route: meta.route,
    zdr: meta.zdr,
  };

  if (ctx.json) {
    printJson(summary);
    return;
  }

  const { green, bold, dim } = ctx.style;
  process.stdout.write(
    `${green("Saved")} ${bold(values.output)} ${dim(`(${audio.length} bytes, ${values.model}, voice=${values.voice})`)}\n`,
  );
}
