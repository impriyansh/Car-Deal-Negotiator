// Page three: check the final paperwork against the deal that was agreed.
import { h, fill, toast } from "./dom.js";
import { readQuote } from "./reader.js";
import { comparePaperwork } from "./checks.js";
import { quoteForm } from "./quoteForm.js";
import { money } from "./format.js";
import { face } from "./faces.js";

const WORDS = { same: "Same", better: "Better for you", worse: "Worse for you", new: "New line", gone: "Missing", unclear: "Ask" };
const show = (key, v) => (v === null || v === undefined ? "-" : typeof v === "string" ? v : ["months", "miles"].includes(key) ? v.toLocaleString("en-US") : ["moneyFactor"].includes(key) ? String(v) : ["apr", "residualPct", "taxRate"].includes(key) ? `${v}%` : money(v));

export function showSign(root, { agreed }) {
  const sides = {};
  const out = h("section", { class: "card", hidden: true, "aria-live": "polite" });

  const side = (key, title, hint, extra) => {
    const box = h("textarea", { rows: 6, "aria-label": title, placeholder: hint, spellcheck: "false" });
    const holder = h("div");
    const use = (quote) => {
      sides[key] = quoteForm(quote, { onChange: compare, heading: title, small: true, all: !Object.keys(quote).some((k) => !["kind", "addons"].includes(k)) });
      fill(holder, sides[key].el);
      compare();
    };
    return h("div", { class: "card" }, h("h2", {}, title), box,
      h("div", { class: "row" }, h("button", { class: "main", onclick: () => { const r = readQuote(box.value); r.found ? use(r.quote) : toast("I couldn't find any numbers in that"); } }, "Read it"), extra?.(use)), holder);
  };

  function compare() {
    if (!sides.agreed || !sides.paper) return;
    const rows = comparePaperwork(sides.agreed.get(), sides.paper.get());
    const bad = rows.filter((r) => r.ask);
    out.hidden = false;
    fill(out,
      h("h2", {}, bad.length ? `${bad.length} ${bad.length === 1 ? "line needs" : "lines need"} an answer before you sign` : "Everything that's listed matches or is better"),
      h("div", { class: "scroll" }, h("table", { role: "table" }, h("thead", { role: "rowgroup" }, h("tr", { role: "row" }, ...["Line", "Agreed", "Paperwork", ""].map((t) => h("th", { role: "columnheader", scope: "col" }, t)))),
        h("tbody", { role: "rowgroup" }, ...rows.map((r) => h("tr", { role: "row", class: bad.includes(r) ? "bad" : r.state }, h("th", { role: "rowheader", scope: "row" }, r.label), h("td", { role: "cell" }, show(r.key, r.agreed)), h("td", { role: "cell" }, show(r.key, r.paper)), h("td", { role: "cell", class: bad.includes(r) ? "pen" : "" }, r.note ?? WORDS[r.state])))))),
      h("p", { class: "hint" }, "Also read the contract itself. Check the name, the VIN, the miles per year, and that no extra was added on a separate page."));
  }

  fill(root,
    h("div", { class: "peek", "aria-hidden": "true" }, face(2, "happy")),
    h("div", { class: "card intro" }, h("p", { class: "big" }, "Check the final paperwork against your deal"), h("p", {}, "Extras and small changes can show up at the last step. Ask for the paperwork before you go in, then compare it here line by line.")),
    h("div", { class: "two even" },
      side("agreed", "The deal you agreed to", "Paste the dealer's last written offer", (use) => h("button", { onclick: () => { const q = agreed(); q ? use(q) : toast("There's no best offer yet on the other page"); } }, "Use my best offer")),
      side("paper", "The final paperwork", "Paste or type what the contract or worksheet says", (use) => h("button", { onclick: () => use({ kind: sides.agreed?.get().kind ?? "lease", addons: [] }) }, "Type it in"))),
    out);
}
