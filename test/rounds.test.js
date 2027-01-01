import { test } from "node:test";
import assert from "node:assert/strict";
import { readBoard, scoreOffer, addOffer, markAsked, markOut, markGone, markReplied, removeDealer } from "../src/rounds.js";
import { firstMessage, againMessage, aCar } from "../src/messages.js";
import { checkQuote, comparePaperwork } from "../src/checks.js";
import { readDeal } from "../src/math.js";

const lease = (monthly, more = {}) => ({ kind: "lease", monthly, monthlyHasTax: true, months: 36, miles: 10000, dueAtSigning: monthly, ...more });
const start = (names, want = { kind: "lease" }) => ({ want, dealers: names.map((id) => ({ id, name: id, offers: [], asks: [] })) });
const state = (board, id, now = 1000) => readBoard(board, now).rows.find((r) => r.dealer.id === id).state;

test("a dealer's newest full quote counts, even when it went up", () => {
  let b = addOffer(start(["A"]), "A", lease(500), { at: 1 });
  b = addOffer(b, "A", lease(540), { at: 2 });
  assert.equal(Math.round(readBoard(b).leader.best.score), 540);
  // When it runs out, the older offer doesn't come back to life.
  assert.equal(readBoard(markGone(b, "A")).leader, null);
});

test("dealers who passed are back in when the best offer gets worse or leaves", () => {
  let b = addOffer(start(["A", "B"]), "A", lease(500), { at: 1 });
  b = addOffer(b, "B", lease(530), { at: 2 });
  b = markOut(b, "B");
  assert.equal(readBoard(addOffer(b, "A", lease(560), { at: 3 })).leader.dealer.id, "B");
  assert.equal(readBoard(markGone(b, "A")).leader.dealer.id, "B");
  assert.equal(readBoard(removeDealer(b, "A")).leader.dealer.id, "B");
  assert.equal(readBoard(markOut(b, "A", "you're done with them")).leader.dealer.id, "B");
  // A better offer doesn't bring anyone back.
  assert.equal(state(addOffer(b, "A", lease(480), { at: 3 }), "B"), "out");
});

test("a dealer who was asked to beat a number that's gone is asked again", () => {
  let b = addOffer(start(["A", "B", "C"]), "A", lease(480), { at: 1 });
  b = addOffer(b, "C", lease(520), { at: 2 });
  b = markAsked(b, "B", { kind: "beat", beat: 480, at: 3 });
  b = markReplied(b, "B", 4);
  assert.equal(state(b, "B"), "held");
  assert.equal(state(markGone(b, "A"), "B"), "ask");
});

test("a dealer who answers without numbers is asked twice and then left alone", () => {
  let b = markAsked(start(["A"]), "A", { kind: "first", at: 1 });
  for (let at = 2; at < 6; at += 2) {
    b = markReplied(b, "A", at);
    assert.equal(state(b, "A"), "again");
    b = markAsked(b, "A", { kind: "again", at: at + 1 });
  }
  assert.equal(state(markReplied(b, "A", 9), "A"), "empty");
});

test("no tax questions where there's no sales tax, and one clear reason for the wrong kind", () => {
  assert.equal(scoreOffer(lease(500, { monthlyHasTax: undefined }), { kind: "lease", taxRate: 0 }).score, 500);
  assert.deepEqual(scoreOffer({ kind: "buy", price: 30000 }, { kind: "lease" }).why, ["it's a purchase, not a lease"]);
});

test("messages read well for any car", () => {
  assert.equal(aCar({ make: "Audi", model: "Q5" }), "an Audi Q5");
  assert.equal(aCar({ year: 2027, make: "Honda" }), "a 2027 Honda");
  assert.doesNotMatch(firstMessage({ kind: "lease" }), /a the car/);
  assert.match(againMessage({ kind: "buy" }), /out-the-door/);
});

test("the paperwork check catches a different kind of deal, a shorter lease and a different car", () => {
  const agreed = lease(500, { msrp: 45000, price: 42000 });
  const row = (paper, key) => comparePaperwork(agreed, paper).find((r) => r.key === key)?.state;
  assert.equal(row({ ...agreed, kind: "buy" }, "kind"), "unclear");
  assert.equal(row({ ...agreed, months: 24 }, "months"), "unclear");
  assert.equal(row({ ...agreed, msrp: 43000 }, "msrp"), "unclear");
  assert.equal(row(agreed, "price"), "same");
});

test("an out-the-door price alone can still be checked", () => {
  const deal = readDeal({ kind: "buy", outTheDoor: 31000 });
  assert.deepEqual(deal.missing, []);
  assert.ok(checkQuote({ kind: "buy", outTheDoor: 31000 }).findings.some((f) => f.id === "no-price"));
});
