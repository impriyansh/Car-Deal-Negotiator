// The same math and bidding rules as the web page, as a small command line tool.
// The Claude plugin uses it, so Claude never has to do sums in its head.
//
//   node deal.mjs <command> [board.json] < input.json
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { checkQuote, ifTheySayYes, comparePaperwork } from "./checks.js";
import { readQuote, newPart } from "./reader.js";
import { readBoard, addOffer, markAsked, markOut, markIn, markGone, markReplied, scoreOffer } from "./rounds.js";
import { firstMessage, beatMessage, missingMessage, againMessage, acceptMessage, offerLine } from "./messages.js";
import { spotTactics } from "./tactics.js";
import { findNearby, listDate } from "./dealers.js";

const HELP = `Commands. Input is JSON on stdin unless it says otherwise.
  read                  stdin is a dealer's message as plain text. Pulls out the numbers
  check                 { quote, baseMoneyFactor?, residualForMiles?, bankApr? }. What's padded, and what each fix saves
  whatif                { quote, findingIds: [] }. The new payment or price if they say yes
  paperwork             { agreed, paper }. Compares two quotes line by line
  near                  { make, zip, radius }. Dealers in the saved list, nearest first. Needs the internet
  start   board.json    { want: { kind, year, make, model, trim, packages, color, zip, radius, months, miles, taxRate, name } }
  dealers board.json    [{ name, city?, email?, website?, contactPage? }]. Adds dealers and skips ones it has
  status  board.json    no input. Who's winning, and the message each dealer should get next
  sent    board.json    { dealer, kind, beat, text, replyBy? }. Save a message only after it really went out.
                        With no replyBy, they get two days before silence counts as a no
  offer   board.json    { dealer, quote, text?, written? }
  reply   board.json    { dealer }. They answered, but made no offer
  out     board.json    { dealer, reason? }. They can't beat it
  back    board.json    { dealer }. They're in again
  gone    board.json    { dealer }. Their best offer is no longer good`;

const fail = (text) => { console.error(text); process.exit(1); };
const print = (x) => console.log(JSON.stringify(x, null, 2));
const dollars = (n) => (typeof n === "number" ? Math.round(n * 100) / 100 : n);

const [command, file] = process.argv.slice(2);
if (!command || command === "help" || command === "--help") { console.log(HELP); process.exit(0); }

const stdin = () => readFileSync(0, "utf8");
const input = () => { try { return JSON.parse(stdin()); } catch { return fail("The input isn't valid JSON."); } };
const quoteOf = (q) => (q && ["lease", "buy"].includes(q.kind) ? { addons: [], ...q } : fail('A quote needs "kind": "lease" or "buy".'));

function load() {
  if (!file) fail("Say which board file to use.");
  if (!existsSync(file)) fail(`There's no board at ${file}. Make one with "start".`);
  try { return JSON.parse(readFileSync(file, "utf8")); } catch { return fail(`${file} isn't a board I can read.`); }
}
// Write to a new file first, so a crash can't leave half a board behind.
function save(board) {
  writeFileSync(`${file}.new`, JSON.stringify(board, null, 2));
  renameSync(`${file}.new`, file);
  print(status(board));
}
const find = (board, name) =>
  board.dealers.find((d) => d.name.toLowerCase() === String(name ?? "").trim().toLowerCase()) ?? fail(`"${name}" isn't on the board. It has: ${board.dealers.map((d) => d.name).join(", ") || "nobody yet"}.`);

// Two things saved in the same moment couldn't be put in order, so time always moves forward.
const clock = (board) => Math.max(Date.now(), ...board.dealers.flatMap((d) => [d.repliedAt ?? 0, ...d.offers.map((o) => o.at), ...d.asks.map((a) => a.at)]).map((t) => t + 1));

function status(board) {
  const now = readBoard(board);
  const { want } = board;
  const messageFor = (r) => {
    const dealer = r.dealer.name;
    if (r.state === "incomplete") return { kind: "missing", beat: null, text: missingMessage(want, r.latest.why, { dealer }) };
    if (r.state === "again") return { kind: "again", beat: null, text: againMessage(want, { dealer }) };
    if (now.leader && now.leader !== r) return { kind: "beat", beat: now.leader.best.score, text: beatMessage(want, now.leader.best, { dealer, own: r.latest?.quote }) };
    return { kind: "first", beat: null, text: firstMessage(want, { dealer }) };
  };
  return {
    done: now.done,
    summary: now.done ? "Nobody can beat the best offer." : now.todo.length ? `${now.todo.length} to write to.` : now.waiting.length ? `Waiting for ${now.waiting.length}.` : "Add dealers or offers.",
    round: now.rounds,
    best: now.leader && { dealer: now.leader.dealer.name, allIn: dollars(now.leader.best.score), offer: offerLine(now.leader.best.quote), written: now.leader.best.written !== false, accept: now.done ? acceptMessage(want, now.leader.best, { dealer: now.leader.dealer.name }) : undefined },
    dealers: now.rows.map((r) => ({
      name: r.dealer.name, state: r.state, allIn: dollars(r.best?.score ?? null), offers: r.offers.length,
      cantCompare: r.latest?.score === null ? r.latest.why : undefined,
      replyBy: r.state === "waiting" && r.lastAsk.replyBy ? new Date(r.lastAsk.replyBy).toISOString() : undefined,
      email: r.dealer.email, contactPage: r.dealer.contactPage ?? r.dealer.website,
    })),
    next: now.todo.map((r) => ({ dealer: r.dealer.name, ...messageFor(r) })),
  };
}

// The list is on the web page. We only ask for the make's file and a big group of ZIP codes,
// so the person's own ZIP code isn't sent.
const LIST = process.env.CAR_DEAL_LIST ?? "https://impriyansh.github.io/Car-Deal-Negotiator/dealers";
async function fromList(name) {
  const url = `${LIST}/${name}.json`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (r.ok) return await r.json();
  } catch { /* Node can't get through some company networks, and curl often can. */ }
  return JSON.parse(execFileSync("curl", ["-fsS", "--max-time", "15", url], { encoding: "utf8", maxBuffer: 2e7, stdio: ["ignore", "pipe", "ignore"] }));
}

const commands = {
  async near() {
    const { make, zip, radius } = input();
    try {
      const [dealers, listed] = await Promise.all([findNearby({ make, zip: String(zip ?? ""), radius: Number(radius) || 50 }, fromList), listDate(fromList).catch(() => null)]);
      print({ listFrom: listed, dealers: dealers.map((d) => ({ ...d, miles: Math.round(d.miles) })) });
    } catch (e) { fail(e.message); }
  },
  read() {
    const text = newPart(stdin());
    const { quote, unread, found } = readQuote(text);
    print({ found, quote, notSureAbout: unread, whatTheyreSaying: spotTactics(text).map(({ heard, means, say }) => ({ heard, means, say })) });
  },
  check() {
    const { quote, ...known } = input();
    const q = quoteOf(quote);
    const { deal, findings } = checkQuote(q, known);
    print({ allIn: dollars(scoreOffer(q).score), worked: deal, findings: findings.map(({ change, removes, ...f }) => ({ ...f, saved: dollars(f.saved), savedMonthly: dollars(f.savedMonthly) })) });
  },
  whatif() {
    const { quote, findingIds = [], ...known } = input();
    const q = quoteOf(quote);
    print(ifTheySayYes(q, checkQuote(q, known).findings.filter((f) => findingIds.includes(f.id))) ?? { problem: "There aren't enough numbers to work this out." });
  },
  paperwork() {
    const { agreed, paper } = input();
    print(comparePaperwork(quoteOf(agreed), quoteOf(paper)));
  },
  start() {
    if (!file) fail("Say which board file to make.");
    if (existsSync(file)) fail(`${file} is already there. Use it, or pick another name.`);
    const { want } = input();
    for (const k of ["months", "miles", "taxRate", "radius"]) {
      if (want?.[k] === undefined || want[k] === null || want[k] === "") { if (want) delete want[k]; continue; }
      want[k] = Number(String(want[k]).replace(/[,%]/g, ""));
      if (!Number.isFinite(want[k])) fail(`"${k}" must be a number.`);
    }
    if (!["lease", "buy"].includes(want?.kind)) fail('"want" needs "kind": "lease" or "buy".');
    save({ want, dealers: [] });
  },
  dealers() {
    const board = load();
    const list = [input()].flat();
    const have = new Set(board.dealers.map((d) => d.name.toLowerCase()));
    for (const d of list) {
      const name = String(d?.name ?? "").trim();
      if (!name) fail("Every dealer needs a name.");
      if (have.has(name.toLowerCase())) continue;
      have.add(name.toLowerCase());
      board.dealers.push({ ...d, name, id: name.toLowerCase(), offers: [], asks: [] });
    }
    save(board);
  },
  status() { print(status(load())); },
  sent() {
    const board = load();
    const { dealer, kind, beat = null, text = "", replyBy } = input();
    if (!["first", "beat", "missing", "again", "push"].includes(kind)) fail('"kind" must be first, beat, missing, again or push.');
    if (kind === "beat" && typeof beat !== "number") fail('A "beat" message needs the number you asked them to beat.');
    const by = replyBy ? Date.parse(replyBy) : Date.now() + 2 * 24 * 3600 * 1000;
    if (Number.isNaN(by)) fail('"replyBy" must be a date and time, such as 2027-01-15T17:00:00-08:00.');
    save(markAsked(board, find(board, dealer).id, { kind, beat, text, replyBy: by, at: clock(board) }));
  },
  offer() {
    const board = load();
    const { dealer, quote, text = "", written = true } = input();
    save(addOffer(board, find(board, dealer).id, quoteOf(quote), { text, written, at: clock(board) }));
  },
  reply() { const board = load(); save(markReplied(board, find(board, input().dealer).id, clock(board))); },
  out() { const board = load(); const { dealer, reason } = input(); const { id } = find(board, dealer); save(markOut(markReplied(board, id, clock(board)), id, reason, true)); },
  back() { const board = load(); save(markIn(board, find(board, input().dealer).id)); },
  gone() {
    const board = load();
    const d = find(board, input().dealer);
    const next = markGone(board, d.id);
    if (next === board) fail("They have no offer to take off.");
    save(next);
  },
};

if (!Object.hasOwn(commands, command)) fail(`I don't know "${command}".\n${HELP}`);
await commands[command]();
