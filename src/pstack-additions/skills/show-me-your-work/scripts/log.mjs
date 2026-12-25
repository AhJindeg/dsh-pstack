#!/usr/bin/env node
// Append a well-formed row to a show-me-your-work decision log (TSV).
// Usage: node log.mjs <logfile> <phase> <decision> <why> <evidence> <result>
import { appendFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";

const HEADER = "ts\tphase\tdecision\twhy\tevidence\tresult";

export function cleanCell(value) {
  const cleaned = String(value).replace(/[\t\n\r]/g, " ");
  return /^[=+\-@]/.test(cleaned) ? `'${cleaned}` : cleaned;
}

export function appendLogRow(logfile, values, now = new Date()) {
  if (values.length !== 5)
    throw new Error("usage: log.mjs <logfile> <phase> <decision> <why> <evidence> <result>");
  const directory = dirname(logfile);
  if (directory && directory !== "." && !existsSync(directory))
    mkdirSync(directory, { recursive: true });
  if (!existsSync(logfile) || statSync(logfile).size === 0) appendFileSync(logfile, `${HEADER}\n`);
  const timestamp = `${now.toISOString().slice(0, 19)}Z`;
  appendFileSync(logfile, `${[timestamp, ...values.map(cleanCell)].join("\t")}\n`);
}

export function main(argv) {
  if (argv.length !== 6) {
    process.stderr.write("usage: log.mjs <logfile> <phase> <decision> <why> <evidence> <result>\n");
    return 1;
  }
  const [logfile, ...values] = argv;
  appendLogRow(logfile, values);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
