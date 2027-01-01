// All the money math lives here. Nothing in this file touches the page,
// so every number can be tested on its own.

const has = (n) => typeof n === "number" && Number.isFinite(n);
const or0 = (n) => (has(n) ? n : 0);
const sum = (list) => list.reduce((total, x) => total + or0(x.price), 0);

// A "money factor" is just a lease's interest rate written in a confusing way.
// Times 2400 turns it into a normal yearly rate (in percent).
export const toApr = (moneyFactor) => moneyFactor * 2400;
export const toMoneyFactor = (apr) => apr / 2400;

// ---------- Leases ----------

// Which numbers do we still need before we can work out the payment?
export function missingForLease(q) {
  const need = { price: "selling price", msrp: "MSRP", months: "lease length", residualPct: "residual", monthly: "monthly payment" };
  return Object.keys(need).filter((k) => !has(q[k]) || q[k] <= 0).map((k) => need[k]);
}

// The tax added to each payment, as a fraction. If the tax is already listed
// as one dollar amount, it is part of the price, so we don't add it twice.
const leaseTax = (q) => (has(q.salesTax) ? 0 : or0(q.taxRate) / 100);

// What the person really pays each month, with tax.
export function monthlyWithTax(q) {
  if (!has(q.monthly)) return null;
  return q.monthlyHasTax ? q.monthly : q.monthly * (1 + leaseTax(q));
}

// Everything the lease has to cover, before anything is paid at signing.
const leaseBill = (q) =>
  q.price + or0(q.acqFee) + or0(q.docFee) + or0(q.govFees) + or0(q.salesTax) + sum(q.addons ?? []) - or0(q.rebates) - or0(q.tradeIn);

const residualOf = (q) => (q.msrp * q.residualPct) / 100;

// If the quote doesn't say what is due at signing, we assume it's the first payment and any down payment.
const dueOf = (q) => (has(q.dueAtSigning) ? q.dueAtSigning : monthlyWithTax(q) + or0(q.downOnly));

// The amount being leased. The first payment doesn't lower it, but every other
// dollar paid at signing does, whether the dealer calls it a fee or a down payment.
const leasedAmount = (q) => leaseBill(q) - (dueOf(q) - monthlyWithTax(q));

// Work backwards from the payment to find the interest rate hidden in it.
export function hiddenMoneyFactor(q) {
  if (missingForLease(q).length) return null;
  const beforeTax = monthlyWithTax(q) / (1 + leaseTax(q));
  const amount = leasedAmount(q);
  const residual = residualOf(q);
  return (beforeTax - (amount - residual) / q.months) / (amount + residual);
}

// Work forwards: with this rate and this much due at signing, what is the payment?
// The first payment is part of what's due at signing, so the payment shows up on
// both sides of the sum. This is that sum solved for the payment.
export function leasePayment(q, moneyFactor, due) {
  const t = leaseTax(q);
  const residual = residualOf(q);
  const perDollar = 1 / q.months + moneyFactor;
  const top = (leaseBill(q) - due) * perDollar - residual * (1 / q.months - moneyFactor);
  return (top / (1 - (1 + t) * perDollar)) * (1 + t);
}

// The payment if only the first month is due at signing.
export function zeroDownPayment(q, moneyFactor) {
  const t = leaseTax(q);
  const residual = residualOf(q);
  const amount = leaseBill(q);
  return ((amount - residual) / q.months + (amount + residual) * moneyFactor) * (1 + t);
}

export function readLease(q) {
  const missing = missingForLease(q);
  const withTax = monthlyWithTax(q);
  const due = withTax === null ? null : dueOf(q);
  const total = withTax !== null && q.months > 0 ? due + withTax * (q.months - 1) : null;
  const base = {
    kind: "lease", missing, withTax, due, total,
    // If we don't know how much of the payment is tax, the hidden rate would come out wrong.
    taxUnknown: !has(q.salesTax) && q.taxRate !== 0 && (q.monthlyHasTax === undefined || (q.monthlyHasTax && !has(q.taxRate))),
    // The one number that makes two leases fair to compare.
    realMonthly: total === null ? null : total / q.months,
    discountPct: has(q.price) && q.msrp > 0 ? (1 - q.price / q.msrp) * 100 : null,
  };
  if (missing.length) return base;
  const moneyFactor = hiddenMoneyFactor(q);
  return {
    ...base,
    moneyFactor,
    apr: toApr(moneyFactor),
    zeroDown: zeroDownPayment(q, moneyFactor),
    residual: residualOf(q),
    // A rate below zero or above 15% almost always means a number is missing or wrong.
    addsUp: moneyFactor >= -0.00002 && toApr(moneyFactor) <= 15,
    expected: has(q.moneyFactor) ? leasePayment(q, q.moneyFactor, due) : null,
  };
}

// ---------- Buying ----------

export function buyTax(q) {
  if (has(q.salesTax)) return q.salesTax;
  return ((or0(q.price) + or0(q.docFee) + sum(q.addons ?? [])) * or0(q.taxRate)) / 100;
}

// The full price to drive away, with every tax and fee in it.
export const outTheDoor = (q) =>
  or0(q.price) + buyTax(q) + or0(q.acqFee) + or0(q.docFee) + or0(q.govFees) + sum(q.addons ?? []) - or0(q.rebates);

export function loanPayment(amount, apr, months) {
  const r = apr / 1200;
  return Math.abs(r) < 1e-9 ? amount / months : (amount * r) / (1 - (1 + r) ** -months);
}

// There is no neat formula for a loan's rate, so we keep halving the gap until we land on it.
export function hiddenApr(amount, monthly, months) {
  if (!(amount > 0 && monthly > 0 && months > 0)) return null;
  if (monthly * months < amount - 1) return null;
  let low = 0;
  let high = 100;
  if (loanPayment(amount, high, months) < monthly) return null;
  for (let i = 0; i < 60; i++) {
    const mid = (low + high) / 2;
    if (loanPayment(amount, mid, months) < monthly) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

export function readBuy(q) {
  const priced = has(q.price) && q.price > 0;
  const missing = priced || q.outTheDoor > 0 ? [] : ["selling price"];
  const base = { kind: "buy", missing, discountPct: has(q.price) && q.msrp > 0 ? (1 - q.price / q.msrp) * 100 : null };
  if (missing.length) return base;
  const worked = priced ? outTheDoor(q) : null;
  const start = has(q.outTheDoor) ? q.outTheDoor : worked;
  const borrowed = start - or0(q.tradeIn) - or0(q.down);
  const loan = has(q.monthly) && q.monthly > 0 && q.months > 0;
  const apr = loan ? hiddenApr(borrowed, q.monthly, q.months) : null;
  return {
    ...base, worked, outTheDoor: start, borrowed, loan, apr,
    addsUp: !loan || (apr !== null && apr <= 30),
    expected: loan && has(q.apr) ? loanPayment(borrowed, q.apr, q.months) : null,
    interest: loan ? Math.max(0, q.monthly * q.months - borrowed) : 0,
    // Cash price plus whatever the loan costs on top.
    total: loan ? start + Math.max(0, q.monthly * q.months - borrowed) : start,
  };
}

export const readDeal = (q) => (q.kind === "buy" ? readBuy(q) : readLease(q));

// ---------- What if? ----------

// Apply changes to a quote, such as a lower price or a removed add-on, and work out
// the new payment. The amount due at signing stays the same, so nobody can
// make a deal look better by moving money from one pile to the other.
export function whatIf(q, changes) {
  const now = readDeal(q);
  const next = { ...q, ...changes };
  if (changes.removeAddons) next.addons = (q.addons ?? []).filter((_, i) => !changes.removeAddons.includes(i));
  delete next.removeAddons;
  if (q.kind === "buy") {
    if (now.missing.length) return null;
    // Keep the dealer's own total as the starting point and move it by the difference.
    const door = now.outTheDoor + (outTheDoor(next) - outTheDoor(q));
    const borrowed = door - or0(next.tradeIn) - or0(next.down);
    const apr = has(changes.apr) ? changes.apr : now.apr;
    const monthly = now.loan && apr !== null ? loanPayment(borrowed, apr, q.months) : null;
    return {
      outTheDoor: door, monthly,
      saved: monthly === null ? now.outTheDoor - door : (q.monthly - monthly) * q.months,
      savedMonthly: monthly === null ? 0 : q.monthly - monthly,
    };
  }
  if (now.missing.length || !now.addsUp) return null;
  const rate = has(changes.moneyFactor) ? changes.moneyFactor : now.moneyFactor;
  const monthly = leasePayment(next, rate, now.due);
  // The first payment sits inside what's due at signing, which we hold still,
  // so the saving lands on the other payments.
  const saved = (now.withTax - monthly) * (q.months - 1);
  return { monthly, savedMonthly: now.withTax - monthly, saved };
}
