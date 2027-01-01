import { test } from "node:test";
import assert from "node:assert/strict";
import { readQuote } from "../src/reader.js";

// All of these quotes are made up.
const has = (text, want) => {
  const { quote } = readQuote(text);
  for (const [k, v] of Object.entries(want)) assert.deepEqual(quote[k], v, `${k} in: ${text.slice(0, 60)}`);
  return quote;
};

test("reads an itemized lease worksheet", () => {
  has(`2027 Example SUV
MSRP: $48,500
Selling price: $45,900.00
Lease cash rebate: -$1,000
Acquisition fee: $695
Doc fee: $85
Registration: $520
Nitrogen tires: $199
Paint protection package: $995
Residual: 58% ($28,130)
Money factor: .00245
Term: 36 months, 10,000 miles per year
Monthly payment: $689.12 + tax
Total due at signing: $3,500
Call me at 555-201-3344`, {
    kind: "lease", msrp: 48500, price: 45900, rebates: 1000, acqFee: 695, docFee: 85, govFees: 520,
    residualPct: 58, moneyFactor: 0.00245, months: 36, miles: 10000, monthly: 689.12, monthlyHasTax: false, dueAtSigning: 3500,
    addons: [{ name: "Nitrogen tires", price: 199 }, { name: "Paint protection package", price: 995 }],
  });
});

test("reads a casual text message", () => {
  has("Hey! I can do $589/mo plus tax, 36/10 with $3,000 due at signing. MSRP 47,200, selling price 44,100, MF .00231, residual 59%.", {
    kind: "lease", monthly: 589, monthlyHasTax: false, months: 36, miles: 10000, dueAtSigning: 3000,
    msrp: 47200, price: 44100, moneyFactor: 0.00231, residualPct: 59,
  });
});

test("reads a purchase quote", () => {
  has(`Sale price $31,250
Doc fee $499
Title & registration $412
Sales tax $2,187.50
VIN etching $299
Out the door: $34,647.50
Financing: 72 months at 7.9% APR, $561 per month, $2,000 down`, {
    kind: "buy", price: 31250, docFee: 499, govFees: 412, salesTax: 2187.5, outTheDoor: 34647.5,
    months: 72, apr: 7.9, monthly: 561, down: 2000, addons: [{ name: "VIN etching", price: 299 }],
  });
});

test("works out the price from a discount", () => {
  has("MSRP $40,000, dealer discount $3,000, lease 36 months, 12k miles, $450 a month including tax", {
    price: 37000, monthly: 450, monthlyHasTax: true, miles: 12000, kind: "lease",
  });
});

test("turns a residual in dollars into a percent", () => {
  has("Lease. MSRP $50,000. Residual value $29,000.", { residualPct: 58 });
});

test("adds rebates together and skips running totals", () => {
  has("Lease\nLoyalty rebate $500\nLease cash $1,250\nAdjusted cap cost $41,000\nSelling price $43,000", { rebates: 1750, price: 43000 });
});

test("a tax rate is not a dollar amount", () => {
  const q = has("Selling price $30,000. Tax rate 8.875%", { taxRate: 8.875, price: 30000 });
  assert.equal(q.salesTax, undefined);
});

test("keeps lines it doesn't understand so the person can look at them", () => {
  const { quote, unread } = readQuote("Selling price $30,000\nDiamond Club: $1,495");
  assert.deepEqual(unread, [{ name: "Diamond Club", price: 1495 }]);
  assert.equal(quote.addons.length, 0);
});

test("finds nothing in a message with no numbers", () => {
  assert.equal(readQuote("When can you come in for a test drive?").found, 0);
  assert.equal(readQuote("").found, 0);
  assert.equal(readQuote("The 2027 model is here! Call 555-201-3344 or come by at 1200 Main St").found, 0);
});

test("the first name on a line is what its number is for", () => {
  assert.equal(has("Full out-the-door price with tax: $37,420", { outTheDoor: 37420 }).salesTax, undefined);
  has("Out the door including tax, title and license: $37,420", { outTheDoor: 37420 });
  has("Monthly payment with tax: $499\n36 month lease", { monthly: 499, monthlyHasTax: true });
  has("Monthly payment before tax: $499\n36 month lease", { monthly: 499, monthlyHasTax: false });
  has("$499/mo, tax included, 36/10", { monthly: 499, monthlyHasTax: true });
  has("Price after $1,500 rebate: $42,000", { price: 42000 });
  has("The price on the RX 350 is $51,200", { price: 51200 });
  has("Out the door on the RX 350: $55,900", { outTheDoor: 55900 });
  has("Stock #45821, selling price: $51,200", { price: 51200 });
});

test("reads a pasted table", () => {
  has("MSRP | $46,800\nSelling price\t$44,900\nDoc fee      $85\nMiles | 10,000", { msrp: 46800, price: 44900, docFee: 85, miles: 10000 });
  has("MSRP | $46,800 | Selling price | $44,900", { msrp: 46800, price: 44900 });
});

test("a down payment is never the monthly payment", () => {
  const q = has("Lease, 36 months\nDown payment: $2,500\nMonthly payment: $489 including tax\nTotal due at signing: $3,000", { monthly: 489, dueAtSigning: 3000 });
  assert.equal(q.downOnly, undefined);
  has("36 month lease, down payment $2,500, payment $489", { monthly: 489, downOnly: 2500 });
  has("Lease\nFirst payment: $520\nMonthly payment: $489", { monthly: 489 });
});

test("tells money, miles and warranties apart", () => {
  has("$450/mo plus tax, $2k due at signing, 36 months, 10,000 miles per year", { miles: 10000, dueAtSigning: 2000, monthly: 450 });
  has("480 a month w/ tax, 2k down, 36 months, 12k", { miles: 12000, downOnly: 2000 });
  has("We can do $42k out the door", { outTheDoor: 42000, miles: undefined });
  has("Selling price $48,000\nEvery new car comes with our 10-year/100,000-mile powertrain warranty!", { price: 48000, addons: [] });
  has("MSRP $46,800 (includes floor mats)", { msrp: 46800, addons: [] });
  has("Extended warranty: $2,495", { addons: [{ name: "Extended warranty", price: 2495 }] });
  has("Price includes paint protection $995", { price: undefined, addons: [{ name: "Price includes paint protection", price: 995 }] });
});

test("adds the tax to the payment when a worksheet lists them apart", () => {
  const sheet = "Lease, 36 months\nBase payment: $589.00\nTax: $47.12\n";
  has(`${sheet}Total payment: $636.12`, { monthly: 636.12, monthlyHasTax: true, taxRate: 8, salesTax: undefined });
  has(sheet, { monthly: 589, monthlyHasTax: false, taxRate: 8, salesTax: undefined });
  has("Lease, 36 months\nMonthly tax: $47.12\nMonthly payment: $589", { monthly: 589, taxRate: 8 });
});

test("a bare total on a purchase is the out-the-door price", () => {
  has("Sale price: $30,000\nDoc fee: $400\nTotal: $32,900", { outTheDoor: 32900 });
});

test("reads short answers the way people text them", () => {
  has("Lease: 36mo/10k, $3,999 total drive off, $399+tax/mo. MF 0.00198 RV 62%", { monthly: 399, monthlyHasTax: false, dueAtSigning: 3999, residualPct: 62 });
  has("5. $589 with tax, $2,500 due at signing", { monthly: 589, monthlyHasTax: true, dueAtSigning: 2500 });
  has("Cash price $29,900. 60 months @ 5.9%, $3,000 down = $519.25/mo", { apr: 5.9, months: 60, monthly: 519.25, down: 3000, price: 29900 });
  has("Doc fee $150 plus tax. Selling price $30,000", { docFee: 150, monthly: undefined });
});

test("numbers that aren't part of this quote are left alone", () => {
  const q = (t) => readQuote(t).quote;
  assert.equal(q("$0 down, $489 a month including tax, 36 months, 10k miles").downOnly, 0);
  assert.equal(q("APR 5.9% for 60 months, or 3.9% for 36 months. Selling price $30,000, $579 a month for 60 months").apr, 5.9);
  assert.equal(q("Selling price $41,000 for the 2027 model. Call me before 1/15/2027.").price, 41000);
  assert.equal(readQuote("Miles | 12,000\nMonths | 36\nMonthly payment | $450").quote.miles, 12000);
});
