import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SAMPLE_LEASE, DEMO_STEPS, DEMO_DEALERS, SAMPLE_WANT } from "../src/demo.js";

const SCRIPT = "plugin/skills/negotiate-car-deal/scripts/deal.mjs";
const run = (args, input = "") => spawnSync(process.execPath, [SCRIPT, ...args], { input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8" });
const ok = (args, input) => { const r = run(args, input); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };
// Every test gets its own folder, and they're all deleted at the end.
const folders = [];
const folder = () => { const f = mkdtempSync(join(tmpdir(), "deal-")); folders.push(f); return f; };
after(() => folders.forEach((f) => rmSync(f, { recursive: true, force: true })));
const board = () => join(folder(), "car-deal.json");

test("the plugin's script is built from the same code as the page", () => {
  const out = join(folder(), "deal.mjs");
  execFileSync("node_modules/.bin/rolldown", ["src/cli.js", "--platform", "node", "--format", "esm", "--file", out]);
  assert.equal(readFileSync(SCRIPT, "utf8"), readFileSync(out, "utf8"), "run `npm run build:plugin`");
});

test("it reads and checks a quote", () => {
  const { quote } = ok(["read"], SAMPLE_LEASE);
  assert.equal(quote.price, 44650);
  const { findings } = ok(["check"], { quote });
  const ids = findings.filter((f) => f.level === "push").map((f) => f.id);
  assert.ok(ids.length >= 3);
  assert.ok(ok(["whatif"], { quote, findingIds: ids }).saved > 1000);
});

test("it runs a whole bidding war from start to finish", () => {
  const b = board();
  ok(["start", b], { want: SAMPLE_WANT });
  let now = ok(["dealers", b], DEMO_DEALERS.map((name) => ({ name })));
  const quotes = {};
  for (const step of DEMO_STEPS) {
    if (step.send) { for (const m of now.next) now = ok(["sent", b], m); continue; }
    const dealer = DEMO_DEALERS[step.from];
    if (/can't beat|lower than we can go/.test(step.text)) now = ok(["out", b], { dealer });
    else {
      const { quote, found } = ok(["read"], step.text);
      if (!found) { now = ok(["reply", b], { dealer }); continue; }
      // A short answer keeps the parts of the last quote that didn't change, as the skill says to.
      const given = Object.fromEntries(Object.entries(quote).filter(([, v]) => v !== undefined));
      quotes[dealer] = { ...quotes[dealer], ...given, kind: "lease" };
      now = ok(["offer", b], { dealer, quote: quotes[dealer] });
    }
  }
  assert.equal(now.done, true);
  assert.equal(now.best.dealer, "Hilltop Cars");
  assert.match(now.best.accept, /final paperwork/);
  now = ok(["gone", b], { dealer: "Hilltop Cars" });
  assert.equal(now.best.dealer, "Lakeview Auto", "the runner-up takes over, even though they couldn't beat the winner");
});

test("it explains mistakes instead of breaking", () => {
  const b = board();
  assert.match(run(["status", b]).stderr, /no board/);
  ok(["start", b], { want: { kind: "buy" } });
  assert.match(run(["start", b], { want: { kind: "buy" } }).stderr, /already there/);
  assert.match(run(["offer", b], { dealer: "Nobody", quote: { kind: "buy" } }).stderr, /isn't on the board/);
  assert.match(run(["check"], "not json").stderr, /valid JSON/);
  assert.match(run(["toString"]).stderr, /don't know/);
});

test("a dealer who never answers can't keep the plugin waiting forever", () => {
  const b = board();
  ok(["start", b], { want: SAMPLE_WANT });
  ok(["dealers", b], [{ name: "A" }, { name: "B" }]);
  const now = ok(["offer", b], { dealer: "B", quote: { kind: "lease", monthly: 500, monthlyHasTax: true, months: 36, miles: 10000, dueAtSigning: 2000 } });
  const a = ok(["sent", b], now.next[0]).dealers[0];
  assert.equal(a.state, "waiting");
  const hours = (Date.parse(a.replyBy) - Date.now()) / 3600000;
  assert.ok(hours > 47 && hours <= 48);
});

test("it looks in the page's dealer list without sending the ZIP code", async () => {
  const asked = [];
  const server = createServer((q, a) => {
    asked.push(q.url);
    try { a.end(readFileSync(`public/dealers${q.url}`)); } catch { a.writeHead(404).end(); }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const near = (where, input) => new Promise((done) => {
    const p = execFile(process.execPath, [SCRIPT, "near"], { env: { ...process.env, CAR_DEAL_LIST: where } }, (error, out, err) => done({ error, out, err }));
    p.stdin.end(JSON.stringify(input));
  });
  const address = `http://127.0.0.1:${server.address().port}`;
  const { out } = await near(address, { make: "Toyota", zip: "62701", radius: 50 });
  const { listFrom, dealers } = JSON.parse(out);
  assert.match(listFrom, /20\d\d$/);
  assert.ok(dealers.length && dealers.every((d) => d.name && d.miles <= 50));
  assert.ok(asked.length === 3 && !asked.some((url) => url.includes("62701")), asked.join());
  server.close();
  const broken = await near("http://127.0.0.1:9", { make: "Toyota", zip: "62701" });
  assert.match(broken.err, /didn't load/);
});
