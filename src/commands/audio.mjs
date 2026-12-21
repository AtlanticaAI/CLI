import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { CliError, synthesizeSpeech, transcribeAudioFile } from "../client.mjs";
import { printJson, readStdinText } from "../format.mjs";

export async function cmdTranscribe(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      model: { type: "string", short: "m", default: "atlantica-asr-1.0" },
      language: { type: "string", short: "l" },
      script: { type: "string" },
      dialect: { type: "string" },
      diarize: { type: "boolean", default: false },
      format: { type: "string", short: "f", default: "json" },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica transcribe <audio-file> [options]",
        "",
        "Transcribe a local audio file (up to 25 MB: wav, mp3, ogg, m4a, webm, flac).",
        "",
        "Options:",
        "  -m, --model <id>            STT model (default: atlantica-asr-1.0)",
        "                              Also: atlantica-asrd-1.0, atlantica-asrt-1.0, scribe_v3",
        "  -l, --language <code>       Optional language hint (e.g. ary, ar, fr, zgh)",
        "      --script <script>       Tamazight output script: latin, tifinagh, arabic",
        "      --dialect <code|auto>   Tamazight dialect hint: auto, shi, rif, tzm, zgh",
        "      --diarize               Label speakers (Scribe v3)",
        "  -f, --format <fmt>          json (default), verbose_json (3 scripts for Tamazight), text",
        "      --json                  Output structured JSON",
        "",
        "Examples:",
        "  atlantica transcribe voice-note.m4a",
        "  atlantica transcribe tamazight.wav --language zgh --format verbose_json",
      ].join("\n") + "\n",
    );
    return;
  }

  if (positionals.length === 0) {
    throw new CliError("Missing audio file path. Usage: atlantica transcribe <audio-file> [options]", { code: 2 });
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
    language: values.language,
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
      model: { type: "string", short: "m", default: "atlantica-tts-1.0" },
      voice: { type: "string", short: "V" },
      output: { type: "string", short: "o", default: "speech.mp3" },
      "response-format": { type: "string" },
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
        "Synthesize speech from Darija, Arabic, or French text (positional or stdin).",
        "Defaults to native Atlantica TTS (atlantica-tts-1.0, 15 MAD / 100K chars, ZDR).",
        "",
        "Options:",
        "  -m, --model <id>            TTS model (default: atlantica-tts-1.0; also eleven_v4, eleven_v4_turbo)",
        "  -V, --voice <name|id>       Voice name or ID (default: salma for native TTS, Sarah for ElevenLabs)",
        "  -o, --output <path|->       Output audio path (default: speech.mp3; use '-' for stdout)",
        "      --response-format <fmt> Optional output format: mp3, wav, pcm",
        "      --speed <n>             Optional playback speed",
        "      --instructions <text>   Optional delivery instructions",
        "      --json                  Write file and output metadata as JSON",
        "",
        "Examples:",
        '  atlantica speak "مرحبا بيكم في أتلانتيكا" -o welcome.mp3',
        '  echo "Salam, labas?" | atlantica speak --model eleven_v4 --voice Adam -o greeting.mp3',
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

  const responseFormat = values["response-format"];
  if (responseFormat && !["mp3", "wav", "pcm"].includes(responseFormat)) {
    throw new CliError("Invalid --response-format (expected mp3, wav, or pcm).", { code: 2 });
  }

  const voice = values.voice || (values.model.startsWith("eleven_") ? "Sarah" : "salma");

  const { audio, contentType, meta } = await synthesizeSpeech(ctx.runtime, {
    input,
    model: values.model,
    voice,
    speed,
    instructions: values.instructions,
    responseFormat,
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
    voice,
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
    `${green("Saved")} ${bold(values.output)} ${dim(`(${audio.length} bytes, ${values.model}, voice=${voice})`)}\n`,
  );
}
