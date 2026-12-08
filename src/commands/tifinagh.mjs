import { parseArgs } from "node:util";
import { CliError } from "../client.mjs";
import { printJson, readStdinText } from "../format.mjs";
import { allScripts, convert, detectScript } from "../tifinagh.mjs";

export async function cmdTifinagh(args, ctx) {
  const { values, positionals } = parseArgs({
    args,
    options: {
      to: { type: "string", short: "t", default: "tifinagh" },
      "keep-schwa": { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    process.stdout.write(
      [
        "Usage: atlantica tifinagh [text] [options]",
        "",
        "Offline, deterministic Moroccan Tamazight script converter (IRCAM Neo-Tifinagh, Latin, Arabic).",
        "Reads from positional argument or stdin. Free, no API key required.",
        "",
        "Options:",
        "  -t, --to <script>     Target script: tifinagh (default), latin, arabic, or all",
        "      --keep-schwa      Keep schwa (e -> ⴻ) instead of IRCAM default dropping",
        "      --json            Output JSON with detected source script and converted output",
        "",
        "Examples:",
        '  atlantica tifinagh "azul fellawen"',
        '  atlantica tifinagh "ⴰⵣⵓⵍ ⴼⵍⵍⴰⵡⵏ" --to latin',
        '  echo "azul fellawen" | atlantica tifinagh --to all',
      ].join("\n") + "\n",
    );
    return;
  }

  const target = values.to.toLowerCase();
  if (!["tifinagh", "latin", "arabic", "all"].includes(target)) {
    throw new CliError(`Invalid --to '${values.to}'. Expected tifinagh, latin, arabic, or all.`, { code: 2 });
  }

  let input = positionals.join(" ");
  if (!input) {
    input = (await readStdinText()).replace(/\r?\n$/, "");
  }
  if (!input.trim()) {
    throw new CliError("Provide text to convert or pipe text via stdin.", { code: 2 });
  }

  const options = { dropSchwa: !values["keep-schwa"] };
  const detected = detectScript(input);

  if (target === "all") {
    const scripts = allScripts(input, options);
    if (ctx.json) {
      printJson({ input, detectedScript: detected, scripts });
      return;
    }
    const { bold } = ctx.style;
    process.stdout.write(`${bold("Tifinagh:")} ${scripts.tifinagh}\n`);
    process.stdout.write(`${bold("Latin:")}    ${scripts.latin}\n`);
    process.stdout.write(`${bold("Arabic:")}   ${scripts.arabic}\n`);
    return;
  }

  const output = convert(input, target, options);
  if (ctx.json) {
    printJson({ input, detectedScript: detected, targetScript: target, output });
    return;
  }
  process.stdout.write(output + "\n");
}
