// What to do with a dealer's reply once it has been pasted in.
import { readQuote, newPart } from "./reader.js";
import { has } from "./format.js";

// "We can't beat $549 a month", with the number that isn't theirs.
const CANT = /\b(?:can'?t|cannot|can not|couldn'?t|unable to|not able to)\s+(?:beat|match|touch|compete with|compete|do better than|do better|go that low)\b(?:\s+(?:a|the|that|their|your|at))*(?:\s*\$?\s?[\d,]{3,}(?:\.\d\d)?(?:\s*(?:\/|per|a)\s*mo(?:nth)?)?(?:\s*out[- ]the[- ]door)?)?/gi;
const SORRY = /\b(?:sorry|unfortunately|afraid|regret)\b/i;
const GIVES_UP = /\b(?:lower than we can|take (?:that|it|the other) (?:deal|offer)|i'?d take that|good luck with|we'?ll (?:have to )?pass\b(?!\s+(?:this|that|it|them|your|the|along)\b(?!\s+(?:one|time))))/i;
// A short answer often leaves out the parts that didn't change, so we keep these from the last quote.
const TERMS = { lease: ["months", "miles", "dueAtSigning", "monthly", "monthlyHasTax", "taxRate", "salesTax", "msrp"], buy: ["msrp", "taxRate", "outTheDoor"] };

export function readReply(text, { lastQuote = null, want = {} } = {}) {
  const clean = newPart(text).replace(/[’‘]/g, "'");
  const cant = clean.search(CANT) >= 0;
  // "You can't beat that!" after a price is a sales line. So once the number they can't beat
  // is out of the way, see if there's an offer left.
  const { quote, found, unread } = readQuote(clean.replace(CANT, " ; "));
  const hasOffer = ["monthly", "outTheDoor", "dueAtSigning", "price"].some((k) => quote[k] !== undefined);
  const ownPrice = ["monthly", "outTheDoor", "price"].some((k) => quote[k] !== undefined);
  const counter = /\b(?:but|however)\b|\b(?:i|we) (?:can|could) (?:do|offer|get)\b/i.test(clean);
  const statements = clean.split(/(?<=[.!?])\s+|\n/).filter((s) => !s.trim().endsWith("?")).join("\n");
  const gaveUp = found <= 1 && ((cant && (!hasOffer || ((SORRY.test(clean) || !ownPrice) && !counter))) || (GIVES_UP.test(statements) && !(hasOffer && counter)));
  const kept = [];
  if (hasOffer && !gaveUp) {
    if (want.kind) quote.kind = want.kind;
    if (quote.kind === "lease") {
      // On a lease, "down" is only part of what's due at signing.
      if (has(quote.down) && !has(quote.downOnly) && !has(quote.dueAtSigning)) quote.downOnly = quote.down;
      delete quote.down;
    }
    if (lastQuote) {
      for (const k of TERMS[quote.kind]) {
        // "$479 with $4,000 down" changes what's due at signing, so the old total is no good any more.
        if (k === "dueAtSigning" && has(quote.downOnly)) continue;
        // And a new selling price changes the payment and the out-the-door price.
        if (["outTheDoor", "monthly"].includes(k) && has(quote.price) && quote.price !== lastQuote.price) continue;
        // A new word about tax on the payment replaces the old lump sum.
        if (k === "salesTax" && (has(quote.taxRate) || quote.monthlyHasTax !== undefined) && !kept.includes("monthlyHasTax")) continue;
        if (quote[k] === undefined && lastQuote[k] !== undefined) {
          quote[k] = lastQuote[k];
          kept.push(k);
        }
      }
    }
  }
  return { type: gaveUp ? "out" : hasOffer ? "offer" : "talk", quote, kept, unread };
}
