import { test } from "node:test";
import assert from "node:assert/strict";
import { readLease, leasePayment, zeroDownPayment, loanPayment, hiddenApr, readBuy, whatIf } from "../src/math.js";

const near = (a, b, within = 0.01) => assert.ok(Math.abs(a - b) <= within, `${a} should be close to ${b}`);

// The worked example from Edmunds' lease guide: $45,000 car, $43,000 price, $1,200 fees,
// $2,500 off the top, 57% residual, 36 months, 0.00125 money factor, 10.75% tax.
// Their answer is $586.99 a month with tax.
const edmunds = {
  kind: "lease", msrp: 45000, price: 43000, acqFee: 1200, rebates: 2500, residualPct: 57,
  months: 36, taxRate: 10.75, monthly: 530.02, monthlyHasTax: false, addons: [],
};

test("matches the worked lease example from Edmunds", () => {
  near(zeroDownPayment(edmunds, 0.00125), 586.99, 0.02);
  const r = readLease(edmunds);
  near(r.withTax, 586.99, 0.02);
  near(r.moneyFactor, 0.00125, 0.000001);
  near(r.apr, 3, 0.01);
});

test("working forwards and backwards agree, with money due at signing", () => {
  const q = { ...edmunds, dueAtSigning: 3000, salesTax: undefined };
  const monthly = leasePayment(q, 0.002, 3000);
  const r = readLease({ ...q, monthly, monthlyHasTax: true });
  near(r.moneyFactor, 0.002, 1e-9);
  near(r.total, 3000 + monthly * 35);
});

test("only the first payment due at signing is the same as zero down", () => {
  const m = zeroDownPayment(edmunds, 0.00125);
  near(leasePayment(edmunds, 0.00125, m), m, 1e-6);
});

test("tax listed as one amount is not charged twice", () => {
  const q = { ...edmunds, salesTax: 900, monthly: 560, monthlyHasTax: false };
  near(readLease(q).withTax, 560);
});

test("says which numbers are missing instead of guessing", () => {
  const r = readLease({ kind: "lease", monthly: 500, months: 36, addons: [] });
  assert.deepEqual(r.missing, ["selling price", "MSRP", "residual"]);
  near(r.realMonthly, 500);
});

test("spots a lease whose numbers can't be right", () => {
  assert.equal(readLease({ ...edmunds, monthly: 200 }).addsUp, false);
  assert.equal(readLease({ ...edmunds, monthly: 1500 }).addsUp, false);
});

test("a $20,000 loan at 6% for 60 months is $386.66", () => {
  near(loanPayment(20000, 6, 60), 386.66);
  near(hiddenApr(20000, 386.66, 60), 6, 0.01);
  near(loanPayment(12000, 0, 48), 250);
  near(hiddenApr(12000, 250, 48), 0, 0.01);
  assert.equal(hiddenApr(20000, 100, 60), null);
});

test("adds up the out-the-door price", () => {
  const q = { kind: "buy", price: 30000, docFee: 100, govFees: 400, taxRate: 10, rebates: 500, addons: [{ name: "Etch", price: 900 }] };
  const r = readBuy(q);
  near(r.worked, 30000 + 3100 + 100 + 400 + 900 - 500);
  assert.equal(r.loan, false);
});

test("what-if moves the payment and keeps what's due at signing", () => {
  const q = { ...edmunds, dueAtSigning: 3000, addons: [{ name: "Nitrogen", price: 720 }] };
  q.monthly = leasePayment(q, 0.00125, 3000);
  q.monthlyHasTax = true;
  const same = whatIf(q, {});
  near(same.saved, 0, 1e-6);
  const cut = whatIf(q, { removeAddons: [0] });
  // $720 over 36 months is $20 a month, plus a little interest and tax.
  assert.ok(cut.savedMonthly > 20 && cut.savedMonthly < 25);
  near(cut.monthly, leasePayment({ ...q, addons: [] }, 0.00125, 3000), 1e-6);
});

test("what-if on a cash purchase takes the tax off too", () => {
  const q = { kind: "buy", price: 30000, taxRate: 10, addons: [{ name: "Etch", price: 1000 }] };
  near(whatIf(q, { removeAddons: [0] }).saved, 1100);
});
