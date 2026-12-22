#!/usr/bin/env node
// @ts-self-types="./atlantica.d.ts"
import { runCli } from "../src/cli.mjs";

// `atlantica models | head -1` closes the pipe early; that is not an error
process.stdout.on("error", (err) => {
  if (err.code === "EPIPE") process.exit(0);
  throw err;
});

const code = await runCli(process.argv.slice(2));
process.exitCode = code;
