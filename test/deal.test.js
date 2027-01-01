import { test } from "node:test";
import assert from "node:assert/strict";
import { leasePayment, whatIf } from "../src/math.js";
import { checkQuote, ifTheySayYes, comparePaperwork } from "../src/checks.js";
import { readBoard, addOffer, markAsked, markOut, markReplied, scoreOffer } from "../src/rounds.js";
import { firstMessage, beatMessage, missingMessage, replyMessage, acceptMessage } from "../src/messages.js";
import { TACTICS, spotTactics } from "../src/tactics.js";

const near = (a, b, within = 0.01) => assert.ok(Math.abs(a - b) <= within, `${a} should be close to ${b}`);
const ids = (r) => r.findings.map((f) => f.id);

// A made-up lease whose payment really follows from its numbers.
const lease = (over = {}) => {
  const q = {
    kind: "lease", msrp: 48000, price: 45000, acqFee: 695, docFee: 85, govFees: 500, rebates: 1000, residualPct: 58,
    moneyFactor: 0.0025, months: 36, miles: 10000, taxRate: 8, monthlyHasTax: true, dueAtSigning: 3000,
    addons: [{ name: "Nitrogen tires", price: 300 }, { name: "Paint protection", price: 1000 }], ...over,
  };
  if (!("monthly" in over)) q.monthly = leasePayment(q, q.moneyFactor, q.dueAtSigning);
  return q;
};

test("finds add-ons and a marked-up rate, biggest saving first", () => {
  const r = checkQuote(lease(), { baseMoneyFactor: 0.0018 });
  assert.deepEqual(ids(r).slice(0, 3), ["rate", "addon-paint-protection", "addon-nitrogen-tires"]);
  assert.ok(r.findings[0].saved > r.findings[1].saved);
  assert.ok(!ids(r).includes("payment-gap"));
});

test("a yes to everything equals a payment worked out from scratch", () => {
  const q = lease();
  const r = checkQuote(q, { baseMoneyFactor: 0.0018 });
  const yes = ifTheySayYes(q, r.findings.filter((f) => f.level === "push"));
  near(yes.monthly, leasePayment({ ...q, addons: [] }, 0.0018, 3000));
});

test("catches a payment that's higher than the quote's own numbers", () => {
  const q = lease();
  const r = checkQuote({ ...q, monthly: q.monthly + 40 });
  const gap = r.findings.find((f) => f.id === "payment-gap");
  assert.ok(gap);
  assert.ok(gap.saved > 1000);
});

test("talks about the payment before tax when that's how it was quoted", () => {
  const r = checkQuote({ kind: "lease", addons: [], msrp: 46800, price: 44650, rebates: 1000, acqFee: 695, docFee: 85, govFees: 540, residualPct: 59, moneyFactor: 0.00265, months: 36, miles: 10000, monthly: 640, monthlyHasTax: false, taxRate: 8, dueAtSigning: 2999 });
  const gap = r.findings.find((f) => f.id === "payment-gap");
  assert.match(gap.expect, /^\$60\d before tax$/);
});

test("catches a residual set for different miles", () => {
  const r = checkQuote(lease(), { residualForMiles: 59 });
  assert.ok(r.findings.find((f) => f.id === "residual" && f.saved > 0));
});

test("asks for missing numbers and doesn't invent a saving", () => {
  const r = checkQuote({ kind: "lease", monthly: 499, months: 36, addons: [] });
  assert.ok(ids(r).includes("missing"));
  assert.ok(r.findings.every((f) => f.saved === 0));
});

test("checks a purchase: total, loan rate and long loans", () => {
  const q = { kind: "buy", price: 30000, salesTax: 2000, docFee: 400, govFees: 300, outTheDoor: 33500, months: 72, apr: 7, monthly: 620, addons: [] };
  const r = checkQuote(q, { bankApr: 5.5 });
  for (const id of ["otd-gap", "payment-gap", "rate", "long-loan"]) assert.ok(ids(r).includes(id), id);
});

test("compares the final paperwork with the agreed deal", () => {
  const agreed = lease();
  const paper = { ...agreed, price: 45500, miles: 12000, addons: [agreed.addons[0], { name: "Door guards", price: 250 }] };
  const state = Object.fromEntries(comparePaperwork(agreed, paper).map((r) => [r.label, r.state]));
  assert.equal(state["Selling price"], "worse");
  assert.equal(state["Miles a year"], "better");
  assert.equal(state["Door guards"], "new");
  assert.equal(state["Paint protection"], "gone");
  assert.equal(state["Nitrogen tires"], "same");
});

// ---------- The bidding rounds ----------

const want = { kind: "lease", year: "2027", make: "Example", model: "SUV", months: 36, miles: 10000 };
const offer = (monthly, due = 2000) => ({ kind: "lease", monthly, monthlyHasTax: true, months: 36, miles: 10000, dueAtSigning: due, addons: [] });
const start = () => ({ want, dealers: ["A", "B", "C"].map((name) => ({ id: name, name, offers: [], asks: [] })) });
const states = (b, now) => Object.fromEntries(readBoard(b, now).rows.map((r) => [r.dealer.id, r.state]));

test("compares leases on one all-in number, not the monthly payment", () => {
  // $450 with $6,000 down costs more than $520 with only the first payment down.
  assert.ok(scoreOffer(offer(450, 6000), want).score > scoreOffer(offer(520, 520), want).score);
  near(scoreOffer(offer(520, 520), want).score, 520);
});

test("won't rank an offer that's missing something or has the wrong terms", () => {
  assert.equal(scoreOffer({ ...offer(400), dueAtSigning: undefined }, want).score, null);
  assert.equal(scoreOffer({ ...offer(400), miles: 7500 }, want).score, null);
  assert.equal(scoreOffer({ ...offer(400), months: 24 }, want).score, null);
  assert.equal(scoreOffer({ ...offer(400), monthlyHasTax: false }, want).score, null);
  near(scoreOffer({ ...offer(400, 440), monthlyHasTax: false }, { ...want, taxRate: 10 }).score, 440);
});

test("runs rounds until nobody beats the best offer", () => {
  let b = start();
  assert.deepEqual(states(b, 1), { A: "new", B: "new", C: "new" });
  for (const id of ["A", "B", "C"]) b = markAsked(b, id, { kind: "first", at: 1, replyBy: 100 });
  assert.equal(readBoard(b, 2).done, false);
  assert.equal(readBoard(b, 2).waiting.length, 3);

  b = addOffer(b, "A", offer(600), { at: 10 });
  b = addOffer(b, "B", offer(580), { at: 11 });
  // B leads, so A and C are asked to beat it.
  assert.deepEqual(states(b, 12), { A: "ask", B: "leading", C: "ask" });
  const best1 = readBoard(b, 12).leader.best.score;
  b = markAsked(b, "A", { kind: "beat", beat: best1, at: 20, replyBy: 100 });
  b = markAsked(b, "C", { kind: "beat", beat: best1, at: 20, replyBy: 100 });
  assert.equal(readBoard(b, 21).done, false);

  b = addOffer(b, "A", offer(560), { at: 30 });
  b = markOut(b, "C");
  // Now A leads, and B gets a turn to beat A.
  assert.deepEqual(states(b, 31), { A: "leading", B: "ask", C: "out" });
  b = markAsked(b, "B", { kind: "beat", beat: readBoard(b, 31).leader.best.score, at: 40, replyBy: 100 });
  assert.equal(readBoard(b, 41).done, false);
  b = markReplied(b, "B", 50);
  const end = readBoard(b, 51);
  assert.equal(end.done, true);
  assert.equal(end.leader.dealer.id, "A");
});

test("a dealer who never answers can't hold things up past the deadline", () => {
  let b = start();
  b = addOffer(b, "A", offer(500), { at: 5 });
  for (const id of ["B", "C"]) b = markAsked(b, id, { kind: "beat", beat: readBoard(b, 6).leader.best.score, at: 10, replyBy: 100 });
  assert.equal(readBoard(b, 50).done, false);
  assert.equal(readBoard(b, 101).done, true);
  assert.equal(states(b, 101).B, "silent");
});

test("a tiny cut doesn't start a new round", () => {
  let b = start();
  b = addOffer(b, "A", offer(500), { at: 5 });
  for (const id of ["B", "C"]) b = markAsked(b, id, { kind: "beat", beat: readBoard(b, 6).leader.best.score, at: 10, replyBy: 100 });
  b = markOut(b, "C");
  b = addOffer(b, "B", offer(499), { at: 20 });
  // B is now $1 better. A never got asked to beat anything, so A gets one turn.
  assert.deepEqual(states(b, 21), { A: "ask", B: "leading", C: "out" });
  b = markAsked(b, "A", { kind: "beat", beat: readBoard(b, 21).leader.best.score, at: 22, replyBy: 100 });
  b = addOffer(b, "A", offer(498), { at: 30 });
  // A is $1 better again, which is too small to ask B once more.
  assert.equal(readBoard(b, 31).done, true);
});

test("an offer that's missing something gets a question, once", () => {
  let b = start();
  b = markAsked(b, "A", { kind: "first", at: 1, replyBy: 100 });
  b = addOffer(b, "A", { ...offer(400), dueAtSigning: undefined }, { at: 5 });
  assert.equal(states(b, 6).A, "incomplete");
  b = markAsked(b, "A", { kind: "missing", at: 7, replyBy: 100 });
  assert.equal(states(b, 8).A, "waiting");
});

test("a dealer who drops out can't win", () => {
  let b = addOffer(start(), "A", offer(400), { at: 1 });
  b = addOffer(b, "B", offer(450), { at: 2 });
  b = markOut(b, "A", "took the offer back");
  assert.equal(readBoard(b, 3).leader.dealer.id, "B");
});

// ---------- Messages ----------

test("messages read well and never have gaps in them", () => {
  const best = { quote: offer(560), score: 600, written: true };
  const q = lease();
  const r = checkQuote(q, { baseMoneyFactor: 0.0018 });
  const push = r.findings.filter((f) => f.level === "push");
  const all = [
    firstMessage(want), firstMessage({ kind: "buy" }, { dealer: "North" }),
    beatMessage(want, best, { dealer: "South", own: {}, replyBy: Date.UTC(2027, 0, 5, 20) }),
    beatMessage({ ...want, kind: "buy" }, { quote: { kind: "buy", outTheDoor: 31000 }, score: 31000, written: false }),
    missingMessage(want, ["no total due at signing", "it's for 24 months, not 36"]),
    replyMessage(q, push.map((f) => f.ask), { want, after: ifTheySayYes(q, push), ready: true }),
    replyMessage(q, [push[0].ask], { ready: true }), replyMessage(q, []),
    acceptMessage(want, best),
  ];
  for (const m of all) assert.doesNotMatch(m, /undefined|null|NaN|\$-|  |\n\n\n|\.\./, m);
  // Dealers must not learn who made the other offer.
  assert.match(all[2], /\$560 a month including tax/);
  assert.doesNotMatch(beatMessage(want, { ...best, written: false }), /in writing/);
});

test("every tactic has a source, and a common one is spotted", () => {
  for (const t of TACTICS) assert.match(t.source[1], /^https:\/\//);
  assert.equal(spotTactics("That's the best we can do, sorry")[0].id, "final");
  assert.equal(spotTactics("When can you come in?")[0].id, "come-in");
  assert.deepEqual(spotTactics("Here is the quote"), []);
});

test("the paperwork check catches tax and money that moved", () => {
  const agreed = { kind: "lease", monthly: 489, monthlyHasTax: true, dueAtSigning: 2000, addons: [] };
  const asks = (paper) => comparePaperwork(agreed, { kind: "lease", addons: [], ...paper }).filter((r) => r.ask).map((r) => r.key);
  assert.deepEqual(asks({ monthly: 489, monthlyHasTax: false, taxRate: 8, dueAtSigning: 2000 }), ["tax", "monthly"]);
  assert.deepEqual(asks({ monthly: 489, monthlyHasTax: true, downOnly: 4000 }), ["dueAtSigning", "downOnly"]);
  assert.deepEqual(asks({ monthly: 489, monthlyHasTax: true, dueAtSigning: 2000 }), []);
});

test("a tick stays with its add-on when another one is removed", () => {
  const ids = (addons) => checkQuote({ kind: "buy", price: 30000, addons }).findings.filter((f) => f.change?.removeAddons).map((f) => f.id);
  const [a, b] = [{ name: "Tint", price: 200 }, { name: "Etching", price: 300 }];
  assert.ok(ids([b]).every((id) => ids([a, b]).includes(id) && id.includes("etching")));
});
