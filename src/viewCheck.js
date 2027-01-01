// Page one: paste a quote, see what's padded, copy a reply.
import { h, fill, copyText, newId } from "./dom.js";
import { readQuote, newPart } from "./reader.js";
import { checkQuote, ifTheySayYes } from "./checks.js";
import { replyMessage } from "./messages.js";
import { spotTactics } from "./tactics.js";
import { quoteForm, parse } from "./quoteForm.js";
import { face } from "./faces.js";
import { money, percent, has } from "./format.js";
import { SAMPLE_LEASE, SAMPLE_BUY } from "./demo.js";

// The red pen: which line each finding belongs to, and what to scribble next to it.
const PEN = {
  "over-msrp": ["price", () => "That's over the sticker price!"],
  "payment-gap": ["monthly", (f) => `Should be about ${f.expect}. Ask why!`],
  "payment-low": ["monthly", () => "Lower than their own math. Ask why."],
  residual: ["residualPct", () => "Not what you looked up"],
  "otd-gap": ["outTheDoor", () => "More than the lines add up to!"],
  "money-down": ["dueAtSigning", () => "Part of this is a down payment"],
  "long-loan": ["months", () => "That's a long loan"],
  "no-due": ["dueAtSigning", () => "Ask for this!"],
  "no-miles": ["miles", () => "Ask for this!"],
};
function penNotes(findings, q) {
  const notes = {};
  for (const f of findings) {
    if (f.removes !== undefined) notes[`addon-${f.removes}`] = f.level === "push" ? "You don't need this!" : "Optional. Shop around first.";
    else if (f.id === "rate") notes[q.kind === "lease" ? "moneyFactor" : "apr"] = "You can get a better rate";
    else if (PEN[f.id]) notes[PEN[f.id][0]] ??= PEN[f.id][1](f);
  }
  return notes;
}

export function showCheck(root, { onCompete, onExample, onBack }) {
  // Start with an empty box, or with a quote sent over from the bidding page.
  const box = h("textarea", { id: "quote-text", rows: 9, placeholder: "Paste the dealer's email or text here", spellcheck: "false" });
  const results = h("div", { class: "results", hidden: true });
  const note = h("p", { class: "hint", role: "status" });
  const go = (text, example = false) => {
    // Read what's new first. If the numbers are only in the older part, read all of it.
    let fresh = newPart(text);
    if (!readQuote(fresh).found) fresh = text;
    const { quote, unread, found } = readQuote(fresh);
    if (!found) {
      results.hidden = true;
      note.textContent = "I couldn't find any numbers in that. Paste the part with the prices, or type them in yourself.";
      return;
    }
    note.textContent = "";
    draw(quote, unread, fresh, example);
    results.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  };

  fill(root,
    h("div", { class: "peek", "aria-hidden": "true" }, face(3, "happy"), face(0, "happy"), face(1, "happy")),
    h("div", { class: "card intro" },
      h("label", { for: "quote-text", class: "big" }, "Paste a dealer's quote"),
      box,
      h("div", { class: "row" },
        h("button", { class: "main", onclick: () => go(box.value) }, "Check this quote"),
        h("button", { onclick: () => { box.value = SAMPLE_LEASE; go(SAMPLE_LEASE, true); } }, "Try a sample lease"),
        h("button", { onclick: () => { box.value = SAMPLE_BUY; go(SAMPLE_BUY, true); } }, "Try a sample purchase"),
        h("button", { class: "link", onclick: () => draw({ kind: "lease", addons: [] }, [], "", false) }, "Type the numbers in myself")),
      note,
      h("p", { class: "hint" }, "Only have a photo of the quote? On most phones you can press and hold the words in the photo to copy them.")),
    results);

  function draw(quote, unread, text, example, fromBoard = false) {
    results.hidden = false;
    const extras = {};
    const chosen = new Map();
    let ready = false;
    let edited = false;

    const verdict = h("div", { class: "verdict", "aria-live": "polite" });
    const list = h("div", { class: "findings" });
    const target = h("div", { class: "target" });
    const reply = h("textarea", { class: "message", rows: 13, "aria-label": "Your reply", oninput: () => { edited = true; } });
    const form = quoteForm(quote, { onChange: () => { edited = false; refresh(); }, heading: example ? "Sample quote (made up)" : "What the quote says", all: !text });
    const who = h("div", { class: "who" });
    const heard = spotTactics(text);

    const readyId = newId();
    const writtenId = newId();
    const written = h("input", { type: "checkbox", id: writtenId, checked: Boolean(text) });
    const lookup = h("details", { class: "lookup" });

    function refresh() {
      const q = form.get();
      const { deal, findings } = checkQuote(q, extras);
      const sure = !deal.missing.length;

      // The one number that matters, first.
      const big = q.kind === "lease" ? deal.realMonthly : sure ? deal.outTheDoor : null;
      fill(verdict,
        big === null ? h("p", { class: "big" }, "Add the numbers to see what it really costs") : [
          h("p", { class: "label" }, q.kind === "lease" ? "What this lease really costs" : has(q.outTheDoor) ? "What this car costs to drive away" : "About what this car costs to drive away"),
          h("p", { class: "price" }, money(big), q.kind === "lease" && h("small", {}, " a month")),
          h("p", {}, q.kind === "lease"
            ? `That's ${money(deal.total)} over ${q.months} months, counting ${has(q.dueAtSigning) ? `the ${money(q.dueAtSigning)} due at signing` : q.downOnly ? `the first payment and ${money(q.downOnly)} down at signing` : "only the first payment at signing"}${q.monthlyHasTax === false && !has(q.taxRate) && !has(q.salesTax) ? ", before tax" : ""}.`
            : deal.loan && deal.addsUp ? `With this loan you'd pay ${money(deal.total)} in all. ${money(deal.interest)} of that is interest.` : "That's with every tax and fee that's listed."),
        ],
        facts(q, deal));

      // Start with the two or three biggest asks ticked. More than that is easy for a dealer to ignore.
      const asks = findings.filter((f) => f.ask);
      for (const id of [...chosen.keys()]) if (!asks.some((f) => f.id === id)) chosen.delete(id);
      let on = asks.filter((f) => chosen.get(f.id)).length;
      for (const f of asks) {
        if (chosen.has(f.id)) continue;
        const pick = f.level !== "maybe" && on < 3;
        chosen.set(f.id, pick);
        if (pick) on++;
      }
      const focused = document.activeElement?.dataset?.finding;
      fill(list, findings.length ? findings.map(row) : h("p", { class: "good" }, "Nothing here looks padded. Ask another dealer for a quote to see if it's a good price."));
      if (focused) list.querySelector(`[data-finding="${focused}"]`)?.focus();
      form.mark(penNotes(findings, q));
      const mood = findings.some((f) => f.level === "push") ? "worried" : "happy";
      if (!who.querySelector(`.${mood}`)) fill(who, face(1, mood));

      const picked = findings.filter((f) => f.ask && chosen.get(f.id));
      const after = picked.length ? ifTheySayYes(q, picked) : null;
      const worth = after && after.saved >= 1;
      fill(target, worth && [
        h("span", {}, "If they say yes: "),
        h("b", {}, after.monthly !== null && after.monthly !== undefined ? `${money(after.monthly)} a month` : `${money(after.outTheDoor)} out the door`),
        h("span", {}, ` and you save about ${money(after.saved)}`),
      ]);
      target.hidden = !worth;
      if (!edited) reply.value = replyMessage(q, picked.map((f) => f.ask), { after: worth ? after : null, ready });
    }

    const row = (f) => {
      const id = newId("find");
      return h("div", { class: `finding level-${f.level}` },
        f.ask ? h("input", { type: "checkbox", id, "data-finding": f.id, checked: chosen.get(f.id), onchange: (e) => { chosen.set(f.id, e.target.checked); edited = false; refresh(); } }) : h("span", { class: "dot", "aria-hidden": "true" }),
        h("label", { for: f.ask ? id : undefined }, h("b", {}, f.title), h("span", {}, f.detail)),
        f.saved >= 1 && h("span", { class: "saves" }, `saves ${money(f.saved)}`));
    };

    const ask = (key, label, hint, example) => {
      const id = newId();
      return h("div", { class: "ask" }, h("label", { for: id }, label), h("input", { id, type: "text", inputmode: "decimal", placeholder: example, oninput: (e) => { extras[key] = parse(e.target.value); edited = false; refresh(); } }), h("p", { class: "hint" }, hint));
    };
    fill(lookup, h("summary", {}, "Looked up the real rates? Add them to catch more"),
      ask("baseMoneyFactor", "Lender's base money factor (lease)", "Ask on the Edmunds or Leasehackr forums for your car, ZIP code, months and miles.", ".00180"),
      ask("residualForMiles", "Residual for your miles, in % (lease)", "The same forum post usually has this.", "59"),
      ask("bankApr", "Your bank's loan rate, in % (purchase)", "Get a pre-approval from your bank or credit union first.", "5.9"));

    fill(results,
      unread.length ? h("p", { class: "card hint" }, "I wasn't sure about ", ...unread.flatMap((u, i) => [i ? ", " : "", h("button", { class: "link", onclick: (e) => { quote.addons.push({ ...u }); form.set(quote); edited = false; refresh(); e.target.replaceWith(`${u.name} (added)`); } }, `${u.name} (${money(u.price)})`)]), ". Tap it if it's a dealer extra.") : null,
      h("div", { class: "chat" },
        h("div", { class: "side" }, verdict, h("div", { class: "card last" }, lookup)),
        h("div", { class: "conv" },
          h("div", { class: "them" }, who, form.el),
          ...heard.map((t) => tactic(t)),
          h("section", { class: "push" }, h("h2", {}, "What to push on"), h("p", { class: "hint" }, "Tick what you want to ask for. Two or three asks work better than a long list."), list, target),
          h("section", { class: "me" }, h("h2", {}, "Your reply"), reply,
            h("label", { class: "check", for: readyId }, h("input", { type: "checkbox", id: readyId, onchange: (e) => { ready = e.target.checked; edited = false; refresh(); } }), "Say I'm ready to go ahead if they agree (only tick this if it's true)")),
          h("div", { class: "row end" }, h("button", { class: "main", onclick: () => copyText(reply.value, reply) }, "Copy the reply"),
            // A made-up quote must never end up in a message to a real dealer.
            example ? h("button", { onclick: onExample }, "Watch made-up dealers compete")
              // This quote is already on the board. Adding it again would set the dealer against itself.
              : fromBoard ? h("button", { onclick: onBack }, "Back to the dealers") : h("button", { onclick: () => onCompete(structuredClone(form.get()), written.checked) }, "Make other dealers beat this")),
          example || fromBoard ? null : h("label", { class: "check end", for: writtenId }, written, "I have this quote in writing"))));
    refresh();
  }

  return { load: (quote) => { box.value = ""; note.textContent = ""; draw(quote, [], "", false, true); } };
}

function facts(q, deal) {
  const rows = [];
  if (has(deal.discountPct)) rows.push([deal.discountPct >= 0 ? "Off MSRP" : "Over MSRP", percent(Math.abs(deal.discountPct))]);
  if (q.kind === "lease") {
    if (has(deal.apr) && deal.addsUp && !deal.taxUnknown) rows.push(["Interest in the payment", percent(deal.apr)]);
    if (q.msrp > 0 && has(deal.realMonthly)) rows.push(["Monthly cost, as % of MSRP", percent((deal.realMonthly / q.msrp) * 100, 2)]);
  } else if (deal.loan && deal.addsUp) rows.push(["Interest in the payment", percent(deal.apr)]);
  return rows.length ? h("dl", { class: "facts" }, ...rows.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))) : null;
}

export const tactic = (t) => h("div", { class: "tactic" },
  h("p", { class: "bubble" }, `“${t.heard}”`), h("p", { class: "pen" }, t.means), h("p", {}, h("b", {}, "You can say: "), t.say),
  h("p", { class: "hint" }, "Based on advice from ", h("a", { href: t.source[1], target: "_blank", rel: "noopener" }, t.source[0])));
