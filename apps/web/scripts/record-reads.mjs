// Preloaded into `next start` by crawler-smoke.mjs. Appends every project file the server reads
// (outside .next and node_modules) to SMOKE_READ_LOG, so the smoke check can compare runtime reads
// with the files Next traced into the deploy. A file read but not traced exists locally and 500s
// on Vercel.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const log = process.env.SMOKE_READ_LOG;
const skip = [`${path.sep}node_modules${path.sep}`, `${path.sep}.next${path.sep}`];

let recording = false;

function record(target) {
  if (recording) return;
  const file = target instanceof URL ? fileURLToPath(target) : target;
  if (typeof file !== "string") return;
  const abs = path.resolve(file);
  if (abs === log || skip.some((s) => abs.includes(s))) return;
  recording = true;
  try {
    fs.appendFileSync(log, `${abs}\n`);
  } finally {
    recording = false;
  }
}

function wrap(obj, name) {
  const original = obj[name];
  obj[name] = function (target, ...rest) {
    record(target);
    return original.call(this, target, ...rest);
  };
}

if (log) {
  for (const name of ["readFile", "open", "readdir"]) wrap(fs.promises, name);
  for (const name of ["readFile", "readFileSync", "readdir", "readdirSync", "createReadStream"]) wrap(fs, name);
  syncBuiltinESMExports();
}
