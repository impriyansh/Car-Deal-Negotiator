// Writes the messages to dealers. They are short and friendly, and they only
// mention offers that are really on the board.
import { money, percent, has } from "./format.js";
import { trimMf, listOf } from "./checks.js";

export function carName(want = {}) {
  return [want.year, want.make, want.model, want.trim].filter(Boolean).join(" ").trim() || "the car";
}

// The same, as it goes in a sentence: "a 2027 Honda Civic", "an Audi Q5".
export function aCar(want = {}, unknown = "a new car") {
  const name = carName(want);
  return name === "the car" ? unknown : `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;
}

const terms = (want) => {
  if (want.kind === "buy") return "";
  const parts = [want.months && `${want.months} months`, want.miles && `${want.miles.toLocaleString("en-US")} miles a year`].filter(Boolean);
  return parts.length ? ` for ${parts.join(" and ")}` : "";
};

const sign = (want) => (want.name ? `\n\nThanks,\n${want.name}` : "\n\nThanks!");
const deadline = (replyBy) =>
  replyBy ? ` by ${new Date(replyBy).toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }).replace(":00", "")}` : "";

// The first message to every dealer. Everyone gets the same questions, so the answers can be compared.
export function firstMessage(want, { dealer = "", replyBy, listed = null } = {}) {
  const lease = want.kind !== "buy";
  const extras = [want.packages && `with ${want.packages}`, want.color && `in ${want.color}`].filter(Boolean).join(", ");
  const asks = lease
    ? ["MSRP and selling price", "Money factor and residual", "Every rebate, and who qualifies", "Every fee and any dealer add-ons", "Monthly payment with tax, and the total due at signing"]
    : ["Selling price", "Every rebate, and who qualifies", "Every fee and any dealer add-ons", "The full out-the-door price, with tax"];
  return `Hi${dealer ? ` ${dealer} team` : ""},

I'm looking to ${lease ? "lease" : "buy"} ${aCar(want)}${extras ? ` ${extras}` : ""}${terms(want)}. I'm asking a few dealers and will go with the best written offer.${listed ? `

I saw this advertised: ${[listed.title, listed.detail].filter(Boolean).join(", ")}${listed.url ? ` (${listed.url})` : ""}. Can you match it or do better?` : ""}

For a car you have or can get, could you reply${deadline(replyBy)} with these?
${asks.map((a, i) => `${i + 1}. ${a}`).join("\n")}

Please include the VIN. Email is best for me.${sign(want)}`;
}

// Describe an offer in one line, without saying who it came from.
export function offerLine(quote, score) {
  if (quote.kind === "buy") return `${money(quote.outTheDoor)} out the door`;
  const tax = quote.monthlyHasTax ? "including tax" : has(quote.salesTax) ? "with the tax already in the deal" : "plus tax";
  return `${money(quote.monthly)} a month ${tax}, ${money(quote.dueAtSigning)} due at signing, ${quote.months} months, ${quote.miles.toLocaleString("en-US")} miles a year${has(score) ? ` (${money(score)} a month all in)` : ""}`;
}

// The heart of the whole thing: here's the best offer, can you beat it?
export function beatMessage(want, best, { dealer = "", own = null, replyBy } = {}) {
  const lease = best.quote.kind !== "buy";
  const proof = best.written === false ? "" : " I have it in writing and can share the numbers.";
  return `Hi${dealer ? ` ${dealer} team` : ""},

${own ? "Thanks for your offer. " : ""}Another dealer has offered me this on ${aCar(want, "the car I want")}:

${offerLine(best.quote, best.score)}
${proof ? `\n${proof.trim()}\n` : ""}
Can you beat it${deadline(replyBy)}? If so, please send your full quote with ${lease ? "the payment, the total due at signing and every fee" : "the out-the-door price and every fee"}. If you can't, no problem, just let me know.${sign(want)}`;
}

// They wrote back, but there still isn't a quote to compare.
export function againMessage(want, { dealer = "" } = {}) {
  return `Hi${dealer ? ` ${dealer} team` : ""},

Thanks for getting back to me. I'm comparing written quotes before I visit anyone. Could you email me ${want.kind === "buy" ? "the selling price, every fee and the full out-the-door price" : "the selling price, every fee, the monthly payment with tax and the total due at signing"}${terms(want)}?${sign(want)}`;
}

export function missingMessage(want, why, { dealer = "" } = {}) {
  const need = why.map((w) => w.replace(/^no /, "the ").replace(/^it doesn't say if the payment includes tax$/, "whether the payment includes tax"));
  const nouns = need.filter((w) => /^(the|whether)/.test(w));
  const wrong = need.filter((w) => !/^(the|whether)/.test(w));
  const lines = [];
  if (nouns.length) lines.push(`Could you also send me ${listOf(nouns)}?`);
  if (wrong.length) lines.push(`I also noticed ${listOf(wrong)}. Could you redo the quote${terms(want)}?`);
  return `Hi${dealer ? ` ${dealer} team` : ""},

Thanks for the quote. ${lines.join(" ")} I want to compare every offer the same way.${sign(want)}`;
}

const taxed = (q) => (q.monthlyHasTax || has(q.salesTax) || (q.monthlyHasTax === false && has(q.taxRate)) ? " with tax" : q.monthlyHasTax === false ? " before tax" : "");

// Answer one quote with the things the person chose to push on.
// "after" is what the deal becomes if they say yes.
export function replyMessage(quote, asks, { want = {}, dealer = "", after = null, ready = false } = {}) {
  if (!asks.length) return `Hi${dealer ? ` ${dealer} team` : ""},\n\nThanks for the quote. I'm comparing a few offers and will get back to you soon.${sign(want)}`;
  const one = asks.length === 1;
  const target = after && after.savedMonthly >= 1 ? ` By my math, that brings it to about ${money(after.monthly)} a month${quote.kind === "lease" ? `${taxed(quote)}, with the same amount due at signing` : ""}.`
    : after && after.saved >= 1 && has(after.outTheDoor) ? ` By my math, that brings it to about ${money(after.outTheDoor)} out the door.` : "";
  const body = one ? `Could you ${asks[0]}?` : `Could you help me with ${asks.length === 2 ? "two" : asks.length === 3 ? "three" : "a few"} things?\n${asks.map((a, i) => `${i + 1}. ${a[0].toUpperCase()}${a.slice(1)}`).join("\n")}\n`;
  return `Hi${dealer ? ` ${dealer} team` : ""},

Thanks for the quote${want.model ? ` on the ${carName(want)}` : ""}. ${body}${one ? "" : "\n"}${target.trim() ? (one ? target : target.trim()) : ""}${ready ? `${target || one ? " " : ""}If that works, I'm ready to move forward.` : ""}`.replace(/[ \n]+$/, "") + sign(want);
}

export function acceptMessage(want, best, { dealer = "" } = {}) {
  return `Hi${dealer ? ` ${dealer} team` : ""},

Your offer is the best one I have, and I'd like to go ahead:

${offerLine(best.quote)}

Before I come in, please send me the final paperwork with every line on it, and confirm nothing will be added. If it matches, I'm ready to sign.${sign(want)}`;
}

// A short summary of an offer's rate, used on the page and by the plugin.
export const rateLine = (q) => (has(q.moneyFactor) ? `${trimMf(q.moneyFactor)} (${percent(q.moneyFactor * 2400)})` : has(q.apr) ? percent(q.apr, 2) : "not shown");
