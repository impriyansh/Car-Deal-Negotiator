// Looks at one quote and lists what's worth pushing on, in order.
// Each finding can carry an "ask", which is the sentence that goes into the
// reply, and a "change", which lets us work out what a yes would save.
import { readDeal, whatIf, toApr, monthlyWithTax } from "./math.js";
import { money, percent, has } from "./format.js";

// Extras that protect the car or the payments. They can be worth having, but
// they are still optional and the price is open to haggling.
const USEFUL_EXTRA = /warranty|service contract|gap|maintenance|wear|tire (and|&) wheel|key/i;
const PURE_MARKUP = /market adjustment|\badm\b|markup|addendum/i;

export function checkQuote(q, { baseMoneyFactor, residualForMiles, bankApr } = {}) {
  const deal = readDeal(q);
  const out = [];
  const lease = q.kind === "lease";
  const add = (finding) => {
    const effect = finding.change ? whatIf(q, finding.change) : null;
    out.push({ ...finding, saved: effect ? effect.saved : 0, savedMonthly: effect ? effect.savedMonthly : 0 });
  };

  const seen = {};
  (q.addons ?? []).forEach((a, i) => {
    if (!a.price) return;
    const name = a.name || "Extra";
    // The id comes from the name, so a tick stays with its add-on when another one is removed.
    const id = `addon-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    seen[id] = (seen[id] ?? 0) + 1;
    const markup = PURE_MARKUP.test(name);
    const useful = USEFUL_EXTRA.test(name);
    add({
      id: seen[id] > 1 ? `${id}-${seen[id]}` : id, level: useful ? "maybe" : "push", change: { removeAddons: [i] }, removes: i,
      title: `${name}: ${money(a.price)}`,
      detail: markup
        ? "This is extra profit for the dealer, not something you get."
        : useful
          ? "This is optional. If you want it, get a price from your insurer or bank before you say yes."
          : "Add-ons like this are optional, even if it's already on the car.",
      ask: markup ? `take off the ${name} (${money(a.price)})` : `take off the ${name} (${money(a.price)}), I don't need it`,
    });
  });

  if (has(q.msrp) && has(q.price) && q.price > q.msrp + 1) {
    add({
      id: "over-msrp", level: "push", change: { price: q.msrp },
      title: `The price is ${money(q.price - q.msrp)} over MSRP`,
      detail: "MSRP is the maker's suggested price. Before paying more than that, see what other dealers will do.",
      ask: `bring the selling price down to MSRP (${money(q.msrp)})`,
    });
  }

  if (lease) checkLease();
  else checkBuy();

  // Put the biggest savings first, then the questions, then the good-to-knows.
  const order = { push: 0, ask: 1, maybe: 2, know: 3 };
  out.sort((a, b) => order[a.level] - order[b.level] || b.saved - a.saved);
  return { deal, findings: out };

  function checkLease() {
    if (deal.missing.length) {
      add({
        id: "missing", level: "ask", title: `Missing: ${deal.missing.join(", ")}`,
        detail: "Without these, nobody can tell if the payment is fair.",
        ask: `send me the ${listOf(deal.missing)}`,
      });
    }
    if (!has(q.dueAtSigning) && has(q.monthly)) {
      add({
        id: "no-due", level: "ask", title: "It doesn't say what's due at signing",
        detail: "A low payment can hide a big check on day one. Until you know, we assume only the first payment is due"
          + (q.downOnly ? " on top of the down payment." : "."),
        ask: "tell me the total due at signing, and what's in it",
      });
    }
    const sure = !deal.missing.length && !deal.taxUnknown;
    if (!deal.missing.length && deal.taxUnknown) {
      add(q.monthlyHasTax ? {
        id: "tax", level: "know", title: "Add your tax rate to check the interest",
        detail: "This payment has tax in it. Once we know the rate, we can take it out and see what's left.",
      } : {
        id: "tax", level: "ask", title: "It doesn't say if the payment includes tax",
        detail: "If you know, pick one under the payment. Then we can check the interest too.", ask: "tell me if the payment includes tax",
      });
    }
    if (!has(q.moneyFactor) && sure && deal.addsUp) {
      add({
        id: "hidden-rate", level: "ask", title: `The interest rate isn't shown. It works out to about ${percent(deal.apr)}`,
        detail: "We worked it back from the payment. Leases call it the money factor, and some dealers raise it above what the lender charges.",
        ask: "tell me the money factor, and if that's the lender's base rate",
      });
    }
    if (sure && !deal.addsUp) {
      add({
        id: "no-sense", level: "ask", title: "These numbers don't fit together",
        detail: `To get this payment, the interest rate would have to be ${percent(deal.apr)}. A rebate, a fee or one of the numbers is probably missing or wrong.`,
        ask: "send me the full worksheet, because the payment doesn't match the other numbers",
      });
    }
    // If they quoted the payment before tax, talk about it before tax too.
    const beforeTax = q.monthlyHasTax === false && deal.withTax > q.monthly + 0.5;
    const quoted = (v) => money(beforeTax ? (v * q.monthly) / deal.withTax : v);
    const expect = `${quoted(deal.expected ?? 0)}${beforeTax ? " before tax" : ""}`;
    const gap = sure && has(deal.expected) ? deal.withTax - deal.expected : 0;
    if (deal.addsUp && gap > Math.max(5, deal.expected * 0.01)) {
      add({
        id: "payment-gap", level: "push", expect, change: { moneyFactor: q.moneyFactor },
        title: `The payment is ${quoted(gap)} a month higher than their own numbers give`,
        detail: `With the price, rate and residual they listed, it should be about ${expect}. Something isn't on the sheet.`,
        ask: `explain the payment, because your numbers come out to about ${quoted(deal.expected)} a month${beforeTax ? " before tax" : ""}`,
      });
    } else if (deal.addsUp && gap < -Math.max(5, (deal.expected ?? 0) * 0.01)) {
      add({
        id: "payment-low", level: "ask", title: `The payment is ${quoted(-gap)} a month lower than their own numbers give`,
        detail: "There may be a rebate they didn't list. Ask, so it doesn't change when you sign.",
        ask: "list every rebate in this quote, so I can check I qualify",
      });
    }
    const rate = q.moneyFactor ?? (sure ? deal.moneyFactor : undefined);
    if (has(baseMoneyFactor) && has(rate) && deal.addsUp && rate > baseMoneyFactor * 1.02) {
      add({
        id: "rate", level: "push", change: sure ? { moneyFactor: baseMoneyFactor } : undefined,
        title: `The rate looks marked up: about ${percent(toApr(rate))} instead of ${percent(toApr(baseMoneyFactor))}`,
        detail: "You told us the lender's base rate. The difference is usually the dealer's to give back.",
        ask: `use the base money factor of ${trimMf(baseMoneyFactor)}`,
      });
    }
    if (has(residualForMiles) && has(q.residualPct) && Math.abs(residualForMiles - q.residualPct) >= 0.5) {
      const better = residualForMiles > q.residualPct;
      add({
        id: "residual", level: better ? "push" : "ask", change: better ? { residualPct: residualForMiles } : undefined,
        title: `The residual is ${percent(q.residualPct)}, but you expected ${percent(residualForMiles)}`,
        detail: "The residual depends on the miles you're allowed. This sheet may be priced for a different number of miles than you agreed.",
        ask: `confirm the miles per year in this quote, because I expected a ${percent(residualForMiles)} residual${q.miles ? ` for ${q.miles.toLocaleString("en-US")} miles` : ""}`,
      });
    }
    if (!has(q.miles)) {
      add({ id: "no-miles", level: "ask", title: "It doesn't say how many miles you get", detail: "Going over the limit costs extra per mile when you return the car.", ask: "confirm how many miles a year this includes" });
    }
    if (has(q.dueAtSigning) && has(deal.withTax)) {
      const extra = q.dueAtSigning - deal.withTax - (q.acqFee ?? 0) - (q.docFee ?? 0) - (q.govFees ?? 0) - (q.salesTax ?? 0);
      if (extra > 500) {
        add({
          id: "money-down", level: "know", title: `About ${money(extra)} of what's due at signing is a down payment`,
          detail: `It makes the payment look smaller, but it isn't a discount. If the car is stolen or totaled, you may not get it back.${has(deal.zeroDown) && deal.addsUp ? ` With only the first payment due, this lease would be about ${money(deal.zeroDown)} a month.` : ""}`,
        });
      }
    }
    if (q.downOnly && !has(q.dueAtSigning)) {
      add({ id: "down-only", level: "know", title: `${money(q.downOnly)} down may not be the whole amount due`, detail: "Fees and the first payment are often added on top. Ask for the total." });
    }
  }

  function checkBuy() {
    if (deal.missing.length) {
      add({ id: "missing", level: "ask", title: "There's no selling price here", detail: "A monthly payment alone can hide almost anything.", ask: "send me the selling price and the full out-the-door price, itemized" });
      return;
    }
    if (deal.worked === null) {
      add({ id: "no-price", level: "ask", title: "The total isn't broken down", detail: "You have the full price, but not what's in it. Add-ons and fees are easy to miss that way.", ask: "send me the selling price, and every tax, fee and add-on in that total" });
    }
    if (!has(q.outTheDoor)) {
      add({
        id: "no-otd", level: "ask", title: "There's no out-the-door price",
        detail: `From what's listed, it comes to about ${money(deal.worked)}. Get their total in writing, with every tax and fee in it.`,
        ask: "send me the full out-the-door price in writing, with every tax and fee listed",
      });
    } else if (deal.worked !== null && (has(q.salesTax) || has(q.taxRate)) && q.outTheDoor - deal.worked > Math.max(25, deal.worked * 0.002)) {
      const gap = q.outTheDoor - deal.worked;
      add({
        id: "otd-gap", level: "ask", title: `Their total is ${money(gap)} more than the lines add up to`,
        detail: "Something in the total isn't listed.", ask: `explain the extra ${money(gap)}, because the lines add up to ${money(deal.worked)}`,
      });
    }
    if (!deal.loan) return;
    if (!deal.addsUp) {
      add({ id: "no-sense", level: "ask", title: "The loan numbers don't fit together", detail: "The payment doesn't match the price and length of the loan. One of the numbers is probably missing or wrong.", ask: "send me the amount financed, the APR and the length of the loan" });
      return;
    }
    const gap = has(deal.expected) ? q.monthly - deal.expected : 0;
    if (gap > Math.max(3, (deal.expected ?? 0) * 0.01)) {
      add({
        id: "payment-gap", level: "push", expect: money(deal.expected), change: { apr: q.apr }, title: `The payment is ${money(gap)} a month higher than it should be`,
        detail: `At ${percent(q.apr, 2)} it should be about ${money(deal.expected)}. Extras are sometimes folded into the payment without being listed.`,
        ask: `explain the payment, because at ${percent(q.apr, 2)} it should be about ${money(deal.expected)}`,
      });
    } else if (!has(q.apr)) {
      add({ id: "hidden-rate", level: "ask", title: `The loan's rate isn't shown. It works out to about ${percent(deal.apr)}`, detail: "The dealer can add to the rate the lender gave them, and that part is open to haggling.", ask: "tell me the APR, and if that's the lowest rate the lender approved" });
    }
    const rate = q.apr ?? deal.apr;
    if (has(bankApr) && rate > bankApr + 0.05) {
      add({
        id: "rate", level: "push", change: { apr: bankApr }, title: `Your bank offered ${percent(bankApr, 2)}, and this is ${percent(rate, 2)}`,
        detail: "Ask them to beat it. If they can't, use your bank's loan.", ask: `beat my bank's rate of ${percent(bankApr, 2)}`,
      });
    }
    if (q.months > 60) {
      add({ id: "long-loan", level: "know", title: `${q.months} months is a long loan`, detail: `The payment looks smaller, but you'd pay about ${money(deal.interest)} in interest, and you could owe more than the car is worth.` });
    }
  }
}

// Put "a", "b" and "c" together the way people say them.
export function listOf(items) {
  if (items.length < 2) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export const trimMf = (mf) => String(Number(mf.toFixed(5))).replace(/^0/, "");

// What the payment or price becomes if the dealer says yes to these findings.
export function ifTheySayYes(q, findings) {
  const changes = {};
  const removed = [];
  for (const f of findings) {
    if (f.change?.removeAddons) removed.push(...f.change.removeAddons);
    else Object.assign(changes, f.change);
  }
  // A better rate beats "use the rate on your own sheet".
  const rate = findings.find((f) => f.id === "rate");
  if (rate) Object.assign(changes, rate.change);
  if (removed.length) changes.removeAddons = removed;
  return whatIf(q, changes);
}

// ---------- Before you sign ----------

const LINES = {
  msrp: "MSRP", price: "Selling price", monthly: "Monthly payment", dueAtSigning: "Due at signing", outTheDoor: "Out-the-door price",
  months: "Months", miles: "Miles a year", moneyFactor: "Money factor", apr: "APR", residualPct: "Residual", rebates: "Rebates",
  acqFee: "Acquisition fee", docFee: "Doc fee", govFees: "Title and registration", taxRate: "Tax rate", salesTax: "Sales tax", down: "Down payment", downOnly: "Down payment", tradeIn: "Trade-in",
};
// A change in these means it's a different car or a different lease, not a better or worse one.
const DIFFERENT = (key, lease) => key === "msrp" || (key === "months" && lease);
// For these, a bigger number is good for the buyer.
const MORE_IS_GOOD = new Set(["miles", "residualPct", "rebates", "tradeIn"]);

// A cost that shows up only in the paperwork needs an answer. So does a promise that's gone from it.
const NEW_COST = new Set(["acqFee", "docFee", "govFees", "salesTax", "down", "downOnly", "addon"]);
const PROMISE = new Set(["price", "apr", "monthly", "dueAtSigning", "outTheDoor", "months", "miles", "rebates", "tradeIn"]);
const taxWords = (q) => (q.monthlyHasTax === true || has(q.salesTax) ? "included" : q.monthlyHasTax === false ? "extra" : "not said");

// Compare the final paperwork with the deal that was agreed, line by line.
// "ask" is true for every line to clear up before signing.
export function comparePaperwork(agreed, paper) {
  const rows = [];
  const lease = agreed.kind === "lease";
  if (agreed.kind !== paper.kind) rows.push({ key: "kind", label: "Kind of deal", agreed: lease ? "lease" : "purchase", paper: lease ? "purchase" : "lease", state: "unclear" });
  if (agreed.kind === "lease" && has(agreed.monthly) && has(paper.monthly)) {
    const [a, b] = [taxWords(agreed), taxWords(paper)];
    if (a !== b) rows.push({ key: "tax", label: "Tax in the payment", agreed: a, paper: b, state: b === "extra" ? "worse" : a === "extra" ? "better" : "unclear" });
    // "$489 plus tax" isn't the same as "$489 with tax", so compare them both with tax when we can.
    const rate = agreed.taxRate ?? paper.taxRate;
    if (a !== b && has(rate) && ![a, b].includes("not said")) {
      const full = (q) => Math.round(monthlyWithTax({ ...q, taxRate: q.taxRate ?? rate }) * 100) / 100;
      agreed = { ...agreed, monthly: full(agreed) };
      paper = { ...paper, monthly: full(paper) };
    }
  }
  for (const [key, label] of Object.entries(LINES)) {
    const [a, b] = [agreed[key], paper[key]];
    if (!has(a) && !has(b)) continue;
    if (!has(a) || !has(b)) {
      rows.push({ key, label, agreed: a ?? null, paper: b ?? null, state: has(a) ? "gone" : "new", ...(has(a) && key === "moneyFactor" ? { note: "Often left out. Ask for it" } : {}) });
      continue;
    }
    const same = Math.abs(a - b) < (key === "moneyFactor" ? 0.000005 : 0.5) && !(["apr", "taxRate"].includes(key) && Math.abs(a - b) >= 0.01);
    rows.push({ key, label, agreed: a, paper: b, state: same ? "same" : DIFFERENT(key, lease) ? "unclear" : (b > a) === MORE_IS_GOOD.has(key) ? "better" : "worse" });
  }
  const norm = (s) => (s || "Extra").toLowerCase().replace(/[^a-z0-9]/g, "");
  const left = [...(agreed.addons ?? [])];
  for (const extra of paper.addons ?? []) {
    const i = left.findIndex((x) => norm(x.name) === norm(extra.name));
    const was = i >= 0 ? left.splice(i, 1)[0] : null;
    const state = !was ? "new" : Math.abs(was.price - extra.price) < 0.5 ? "same" : extra.price > was.price ? "worse" : "better";
    rows.push({ key: "addon", label: extra.name || "Extra", agreed: was?.price ?? null, paper: extra.price, state });
  }
  for (const x of left) rows.push({ key: "addon", label: x.name || "Extra", agreed: x.price, paper: null, state: "gone" });
  return rows.map((r) => ({ ...r, ask: r.state === "worse" || r.state === "unclear" || (r.state === "new" && NEW_COST.has(r.key)) || (r.state === "gone" && PROMISE.has(r.key)) }));
}
