import { test } from "node:test";
import assert from "node:assert/strict";
import { readReply } from "../src/replies.js";
import { readQuote } from "../src/reader.js";
import { checkQuote } from "../src/checks.js";
import { readBoard, addOffer, markAsked, markOut, markReplied } from "../src/rounds.js";
import { DEMO_DEALERS, DEMO_STEPS, SAMPLE_WANT, SAMPLE_LEASE, SAMPLE_BUY } from "../src/demo.js";

test("tells an offer, a no and small talk apart", () => {
  assert.equal(readReply("We can't beat $549. You got a good one.").type, "out");
  assert.equal(readReply("When can you come in?").type, "talk");
  assert.equal(readReply("$549/mo including tax, $2,400 due at signing").type, "offer");
});

test("keeps the terms from the last quote when a short reply leaves them out", () => {
  const first = readQuote("Lease 36 months, 10k miles, $575 a month including tax").quote;
  const { quote, kept } = readReply("Total due at signing is $4,900. Everything else is the same.", { lastQuote: first, want: { kind: "lease" } });
  assert.equal(quote.monthly, 575);
  assert.equal(quote.dueAtSigning, 4900);
  assert.ok(kept.includes("months") && kept.includes("monthly"));
});

test("the sample quotes give the page something real to say", () => {
  const lease = checkQuote(readQuote(SAMPLE_LEASE).quote);
  assert.equal(lease.deal.addsUp, true);
  assert.ok(lease.findings.filter((f) => f.level === "push").length >= 3);
  const buy = checkQuote(readQuote(SAMPLE_BUY).quote);
  assert.equal(buy.deal.addsUp, true);
  assert.ok(buy.findings.some((f) => f.level === "push"));
});

test("the made-up bidding war plays to the end and the right dealer wins", () => {
  let b = { want: SAMPLE_WANT, dealers: DEMO_DEALERS.map((name, i) => ({ id: String(i), name, offers: [], asks: [] })) };
  let at = 1000;
  DEMO_STEPS.forEach((step, n) => {
    at += 1000;
    const now = readBoard(b, at);
    assert.equal(now.done, false, `finished too early, at step ${n}`);
    if (step.send) {
      assert.ok(now.todo.length, `nobody to write to at step ${n}`);
      for (const r of now.todo) b = markAsked(b, r.dealer.id, { kind: { new: "first", incomplete: "missing", again: "again", ask: "beat" }[r.state], beat: r.state === "ask" ? now.leader.best.score : null, at, replyBy: at + 1e6 });
      return;
    }
    const id = String(step.from);
    const row = now.rows[step.from];
    const r = readReply(step.text, { lastQuote: row.latest?.quote, want: SAMPLE_WANT });
    b = r.type === "offer" ? addOffer(b, id, r.quote, { at }) : r.type === "out" ? markOut(b, id) : markReplied(b, id, at);
  });
  const end = readBoard(b, at + 1000);
  assert.equal(end.done, true);
  assert.equal(end.leader.dealer.name, "Hilltop Cars");
});

test("more money down means the old total due at signing is out of date", () => {
  const last = readQuote("Lease 36 months, 10k miles, $530 a month including tax, $2,500 due at signing").quote;
  const { quote } = readReply("I can do $479/mo including tax with $4,000 down.", { lastQuote: last, want: { kind: "lease" } });
  assert.equal(quote.monthly, 479);
  assert.equal(quote.dueAtSigning, undefined);
  assert.equal(quote.downOnly, 4000);
});

test("a better price with a number missing keeps the bidding open", () => {
  let b = { want: { kind: "buy" }, dealers: ["N", "S"].map((id) => ({ id, name: id, offers: [], asks: [] })) };
  const buy = (outTheDoor) => ({ kind: "buy", addons: [], outTheDoor });
  b = addOffer(b, "N", buy(33000), { at: 1 });
  b = addOffer(b, "S", buy(32500), { at: 2 });
  b = markAsked(b, "N", { kind: "beat", beat: 32500, at: 3, replyBy: 100 });
  const r = readReply("New selling price is $28,500.", { lastQuote: buy(33000), want: b.want });
  b = addOffer(b, "N", r.quote, { at: 4 });
  assert.equal(readBoard(b, 5).rows[0].state, "incomplete");
  assert.equal(readBoard(b, 5).done, false);
  // Once we've asked for the missing number, they get time to answer.
  b = markAsked(b, "N", { kind: "missing", at: 6, replyBy: 100 });
  assert.equal(readBoard(b, 7).rows[0].state, "waiting");
});

test("knows a real no from a sales line", () => {
  const want = { kind: "lease" };
  const type = (t, w = want) => readReply(t, { want: w }).type;
  assert.equal(type("$479 a month including tax. You can't beat that!"), "offer");
  assert.equal(type("Sorry, we can't beat $549 a month."), "out");
  assert.equal(type("We cannot beat $549 a month with $2,000 due at signing."), "out");
  assert.equal(type("That's lower than we can go."), "out");
  assert.equal(type("I'd take that deal."), "out");
  assert.equal(type("Should you take that deal? When can you come in?"), "talk");
  assert.equal(type("We'll pass this along to my manager."), "talk");
  const { type: kind, quote } = readReply("I can't match $28,900 but I can do $29,300 out the door.", { want: { kind: "buy" } });
  assert.equal(kind, "offer");
  assert.equal(quote.outTheDoor, 29300);
});

test("reads only the new part of an email", () => {
  const text = "I can do $529 a month including tax.\n\nOn Mon, Jan 4, 2027 at 9:00 AM Sam wrote:\n> Can you beat $499 a month including tax?";
  assert.equal(readReply(text, { want: { kind: "lease" } }).quote.monthly, 529);
});

test("a new selling price doesn't keep the old payment", () => {
  const last = readQuote("Lease 36 months, 10k miles, selling price $40,000, $530 a month including tax, $2,500 due at signing").quote;
  const { quote } = readReply("I can drop the selling price to $39,000.", { lastQuote: last, want: { kind: "lease" } });
  assert.equal(quote.price, 39000);
  assert.equal(quote.monthly, undefined);
  assert.equal(quote.months, 36);
});
