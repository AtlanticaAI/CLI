#!/usr/bin/env node
// @ts-self-types="./atlantica.d.ts"
import { runCli } from "../src/cli.mjs";

const code = await runCli(process.argv.slice(2));
process.exitCode = code;
