// The quote, shown as a message from the dealer. Every number can be edited, and
// red pen notes show up next to the lines worth a second look.
import { h, fill, newId } from "./dom.js";

const LEASE = [
  ["The car", [["msrp", "MSRP", "$"], ["price", "Selling price", "$"], ["rebates", "Rebates", "$"], ["tradeIn", "Trade-in", "$"]]],
  ["The lease", [["months", "Months", ""], ["miles", "Miles a year", ""], ["residualPct", "Residual", "%"], ["moneyFactor", "Money factor", ""]]],
  ["Fees and tax", [["acqFee", "Acquisition fee", "$"], ["docFee", "Doc fee", "$"], ["govFees", "Title, registration", "$"], ["taxRate", "Tax rate", "%"], ["salesTax", "Tax on the whole deal", "$"]]],
  ["What you pay", [["downOnly", "Down payment", "$"], ["dueAtSigning", "Total due at signing", "$"], ["monthly", "Monthly payment", "$"]]],
];
const BUY = [
  ["The car", [["msrp", "MSRP", "$"], ["price", "Selling price", "$"], ["rebates", "Rebates", "$"], ["tradeIn", "Trade-in", "$"]]],
  ["Fees and tax", [["acqFee", "Bank fee", "$"], ["docFee", "Doc fee", "$"], ["govFees", "Title, registration", "$"], ["taxRate", "Tax rate", "%"], ["salesTax", "Tax in dollars", "$"]]],
  ["Total", [["outTheDoor", "Out-the-door price", "$"]]],
  ["The loan, if there is one", [["down", "Down payment", "$"], ["months", "Months", ""], ["apr", "APR", "%"], ["monthly", "Monthly payment", "$"]]],
];

// These lines are always there. The others only show up when the quote has them.
const ALWAYS = { lease: ["months", "miles", "taxRate", "dueAtSigning", "monthly"], buy: ["price", "outTheDoor"] };

const show = (v) => (typeof v === "number" && Number.isFinite(v) ? v.toLocaleString("en-US", { maximumFractionDigits: 6 }) : "");
export const parse = (s) => {
  const n = Number(String(s).replace(/[$,%\s]/g, ""));
  return String(s).trim() === "" || !Number.isFinite(n) ? undefined : Math.abs(n);
};

export function quoteForm(quote, { onChange, heading = "The quote", small = false, all = false }) {
  let q = quote;
  const body = h("div", { class: "quote-body" });
  const root = h("section", { class: `quote${small ? " small" : ""}`, "aria-label": heading }, h("div", { class: "quote-head" }, h("b", {}, heading), h("span", { class: "hint" }, "Tap a number to fix it")), body);
  const changed = () => onChange(q);
  let notes = {};

  const field = ([key, label, unit]) => {
    const id = newId();
    return h("div", { class: "line", "data-field": key },
      h("label", { for: id }, label),
      h("span", { class: "num" }, unit === "$" && h("i", {}, "$"),
        h("input", {
          id, type: "text", inputmode: "decimal", autocomplete: "off", value: show(q[key]), placeholder: "-",
          oninput: (e) => { q[key] = parse(e.target.value); changed(); },
          onblur: (e) => { e.target.value = show(q[key]); },
        }), unit === "%" && h("i", {}, "%")));
  };

  function addons() {
    const list = h("div", { class: "addons" });
    const draw = () => fill(list, ...q.addons.map((a, i) => h("div", { class: "line addon", "data-field": `addon-${i}` },
      h("input", { class: "name", type: "text", value: a.name, "aria-label": "Add-on name", placeholder: "Name", oninput: (e) => { a.name = e.target.value; changed(); } }),
      h("span", { class: "num" }, h("i", {}, "$"), h("input", { type: "text", inputmode: "decimal", value: show(a.price), "aria-label": `Price of ${a.name || "add-on"}`, placeholder: "-", oninput: (e) => { a.price = parse(e.target.value); changed(); } })),
      h("button", { type: "button", class: "x", "aria-label": `Remove ${a.name || "add-on"}`, onclick: () => { q.addons.splice(i, 1); draw(); changed(); } }, "×"))),
      h("button", { type: "button", class: "link", onclick: () => { q.addons.push({ name: "", price: undefined }); draw(); mark(); list.querySelectorAll(".name")[q.addons.length - 1]?.focus(); } }, "+ Add a dealer extra"));
    draw();
    return list;
  }

  // A lease and a loan keep the down payment under different names.
  function swap(kind) {
    const [from, to] = kind === "buy" ? ["downOnly", "down"] : ["down", "downOnly"];
    if (q[from] !== undefined) q[to] ??= q[from];
    delete q[from];
    q.kind = kind;
  }

  function draw() {
    const name = newId("kind");
    const kind = (value, label) => h("label", {}, h("input", { type: "radio", name, value, checked: q.kind === value, onchange: () => { swap(value); draw(); changed(); body.querySelector(".pick input:checked").focus(); } }), h("span", {}, label));
    const taxName = newId("tax");
    const tax = (value, label) => h("label", {}, h("input", { type: "radio", name: taxName, checked: q.monthlyHasTax === value, onchange: () => { q.monthlyHasTax = value; changed(); } }), h("span", {}, label));
    const wanted = ([key]) => all || q[key] !== undefined || ALWAYS[q.kind].includes(key);
    const groups = (q.kind === "lease" ? LEASE : BUY).map(([title, fields]) => [title, fields.filter(wanted)]).map(([title, fields]) => (fields.length || title === "What you pay") && h("fieldset", {}, h("legend", {}, title), ...fields.map(field),
      title === "What you pay" && h("div", { class: "pick tax", role: "radiogroup", "aria-label": "Does the payment include tax?" }, tax(true, "Tax included"), tax(false, "Plus tax"))));
    groups.splice(q.kind === "lease" ? 3 : 2, 0, h("fieldset", {}, h("legend", {}, "Dealer extras"), addons()));
    fill(body, h("div", { class: "pick", role: "radiogroup", "aria-label": "Lease or buy" }, kind("lease", "Lease"), kind("buy", "Buy")), ...groups,
      !all && h("button", { type: "button", class: "link", onclick: () => { all = true; draw(); mark(); body.querySelector(".line input").focus(); } }, "Show every line"));
  }
  // Circle the lines a finding is about, and write a short note by each one.
  function mark() {
    body.querySelectorAll("[data-field]").forEach((el) => {
      const note = notes[el.dataset.field];
      el.classList.toggle("marked", Boolean(note));
      el.querySelector(".pen")?.remove();
      if (note) el.append(h("span", { class: "pen" }, note));
    });
  }
  draw();

  return {
    el: root,
    set(next) { q = next; draw(); },
    get: () => q,
    mark(next) { notes = next; mark(); },
  };
}
