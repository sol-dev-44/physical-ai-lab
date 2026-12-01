// Link-preview smoke check against a production build (`next build` first).
//
// LinkedIn, X, Slack and Facebook are "HTML-limited bots": Next skips the prerendered page for them
// and renders on demand, so they hit code paths a browser never does. For each route and user agent
// this asserts a 200 with og:title and og:image in <head>. It also records the files the server
// reads and fails if one is missing from the route's deploy trace (.nft.json): such a file exists
// on this machine but not on Vercel, where the same request 500s.
import { spawn } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const appDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverDir = path.join(appDir, ".next/server/app");

/** [url, app router page that serves it] */
const routes = [
  ["/", "page"],
  ["/experiments", "experiments/page"],
  ["/research", "research/page"],
  ["/builds", "builds/page"],
  ["/builds/household-robot", "builds/[slug]/page"],
  ["/log", "log/page"],
  ["/about", "about/page"],
  ["/harness", "harness/page"],
  ["/harness/replay", "harness/replay/page"],
];

const agents = {
  LinkedInBot: "LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
  Twitterbot: "Twitterbot/1.0",
  facebookexternalhit: "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  Chrome:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/** Files and directories in a page's deploy trace. A directory counts if it holds a traced file. */
function traced(page) {
  const nft = path.join(serverDir, `${page}.js.nft.json`);
  const files = JSON.parse(readFileSync(nft, "utf8")).files.map((f) => path.resolve(path.dirname(nft), f));
  return (p) => files.some((f) => f === p || f.startsWith(p + path.sep));
}

function hasMeta(head, property) {
  return new RegExp(`<meta[^>]+property="${property}"[^>]+content="[^"]+"`).test(head);
}

const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const readLog = path.join(tmpdir(), `crawler-smoke-reads-${process.pid}.txt`);

/** A fresh `next start` per route: its cache starts cold, like a new serverless instance. */
async function startServer() {
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [nextBin, "start", "-p", String(port), "-H", "127.0.0.1"], {
    cwd: appDir,
    env: {
      ...process.env,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import ${pathToFileURL(path.join(appDir, "scripts/record-reads.mjs"))}`,
      SMOKE_READ_LOG: readLog,
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let i = 0; ; i++) {
    if (server.exitCode !== null) throw new Error(`next start exited with ${server.exitCode}`);
    try {
      await fetch(`${base}/robots.txt`);
      return { server, base };
    } catch {
      if (i > 120) {
        server.kill();
        throw new Error("next start did not come up in 60 s");
      }
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

const failures = [];
try {
  for (const [url, page] of routes) {
    const inTrace = traced(page);
    const { server, base } = await startServer();
    try {
      for (const [name, ua] of Object.entries(agents)) {
        writeFileSync(readLog, "");
        const res = await fetch(base + url, { headers: { "user-agent": ua } });
        const html = await res.text();
        const head = html.split("</head>")[0];
        const problems = [];
        if (res.status !== 200) problems.push(`status ${res.status}`);
        for (const tag of ["og:title", "og:image"]) if (!hasMeta(head, tag)) problems.push(`no ${tag} in <head>`);
        const reads = [...new Set(readFileSync(readLog, "utf8").split("\n").filter(Boolean))];
        for (const file of reads.filter((f) => !inTrace(f))) {
          problems.push(`reads ${path.relative(appDir, file)}, which is not traced into the deploy`);
        }
        console.log(problems.length ? `FAIL ${url} ${name}: ${problems.join("; ")}` : `  ok ${url} ${name}`);
        if (problems.length) failures.push(url);
      }
    } finally {
      server.kill();
    }
  }
} finally {
  rmSync(readLog, { force: true });
}

if (failures.length) {
  console.error(`\n${failures.length} crawler check(s) failed.`);
  process.exit(1);
}
console.log(`\nAll ${routes.length * Object.keys(agents).length} crawler checks passed.`);
