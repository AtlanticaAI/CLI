export function createStyler({ noColor = false } = {}) {
  const enabled = !noColor && !process.env.NO_COLOR && Boolean(process.stdout.isTTY);
  const wrap = (code) => (text) => (enabled ? `\x1b[${code}m${text}\x1b[0m` : String(text));
  return {
    bold: wrap("1"),
    dim: wrap("2"),
    red: wrap("31"),
    green: wrap("32"),
    yellow: wrap("33"),
    cyan: wrap("36"),
    magenta: wrap("35"),
  };
}

export function renderTable(headers, rows) {
  const widths = headers.map((h, i) =>
    Math.max(
      String(h).length,
      ...rows.map((r) => stripAnsi(String(r[i] ?? "")).length),
    ),
  );
  const pad = (val, w) => {
    const str = String(val ?? "");
    const visible = stripAnsi(str).length;
    return str + " ".repeat(Math.max(0, w - visible));
  };
  const headerLine = headers.map((h, i) => pad(h, widths[i])).join("  ");
  const sepLine = widths.map((w) => "-".repeat(w)).join("  ");
  const bodyLines = rows.map((r) => r.map((cell, i) => pad(cell, widths[i])).join("  "));
  return [headerLine, sepLine, ...bodyLines].join("\n");
}

export function stripAnsi(str) {
  return str.replace(/\x1b\[[0-9;]*m/g, "");
}

export function printJson(data) {
  process.stdout.write(JSON.stringify(data, null, 2) + "\n");
}

export async function readStdinText({ idleTimeoutMs = 0 } = {}) {
  if (process.stdin.isTTY) return "";
  if (process.stdin.readableEnded) return "";
  return await new Promise((resolve, reject) => {
    const chunks = [];
    let gotData = false;
    let settled = false;
    let timer = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      process.stdin.off("data", onData);
      process.stdin.off("end", onEnd);
      process.stdin.off("error", onError);
    };

    const finish = (value) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const onData = (chunk) => {
      gotData = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    };

    const onEnd = () => {
      finish(Buffer.concat(chunks).toString("utf8"));
    };

    const onError = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    if (idleTimeoutMs > 0) {
      timer = setTimeout(() => {
        if (!gotData) {
          process.stdin.pause();
          finish("");
        }
      }, idleTimeoutMs);
      timer.unref?.();
    }

    process.stdin.on("data", onData);
    process.stdin.on("end", onEnd);
    process.stdin.on("error", onError);
    process.stdin.resume();
  });
}

export function formatMad(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "0.00 MAD";
  if (n > 0 && n < 0.01) return `${n.toFixed(4)} MAD`;
  return `${n.toFixed(2)} MAD`;
}
