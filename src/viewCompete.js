// Page two: the bidding board. It keeps track of every dealer's offers and
// writes the next message, until nobody can beat the best deal.
import { h, fill, newId, toast, copyText } from "./dom.js";
import { readBoard, addOffer, markAsked, markOut, markIn, markGone, markReplied, removeDealer } from "./rounds.js";
import { carName, firstMessage, beatMessage, missingMessage, againMessage, acceptMessage, offerLine } from "./messages.js";
import { listOf } from "./checks.js";
import { readReply } from "./replies.js";
import { newPart } from "./reader.js";
import { findNearby, listDate } from "./dealers.js";
import { REPO } from "./links.js";
import { spotTactics } from "./tactics.js";
import { quoteForm, parse } from "./quoteForm.js";
import { face } from "./faces.js";
import { money } from "./format.js";
import { loadBoard, saveBoard, emptyBoard, loadKey, keyIsKept, saveKey } from "./store.js";
import { SAMPLE_WANT, DEMO_DEALERS, DEMO_STEPS } from "./demo.js";
import { tactic } from "./viewCheck.js";

const STATES = { new: "Not asked yet", incomplete: "Missing numbers", again: "No numbers yet", empty: "Won't give a quote", ask: "Ask them to beat it", waiting: "Waiting for a reply", leading: "Best so far", held: "Didn't beat it", silent: "No answer", out: "Out" };
const MOOD = { leading: "happy", new: "fine", waiting: "worried", ask: "worried", incomplete: "fine", again: "fine", empty: "out", held: "worried", silent: "out", out: "out" };
const ORDER = ["leading", "incomplete", "again", "ask", "new", "waiting", "held", "silent", "empty", "out"];
const web = (url) => { try { const u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`); return u.hostname.includes(".") ? u.href : null; } catch { return null; } };

// The tax rate the person typed belongs with every lease quote that leaves it out.
const withTaxRate = (board, quote) => ({ ...structuredClone(quote), ...(quote.kind === "lease" && quote.taxRate === undefined && board.want.taxRate !== undefined ? { taxRate: board.want.taxRate } : {}) });

export function showCompete(root, { onCheck }) {
  let board = loadBoard();
  let mine = null; // the person's own board, kept safe while the example is playing
  let picked = null; // the dealer whose chat is open
  let showOld = null; // the dealer whose earlier messages are unfolded
  let lastSent = null; // where and when "I sent it" was last pressed
  let held = false; // is a finger or mouse button down right now?
  let wantsIt = false; // is the "I want this deal" part open?
  let running = null; // the AI job that's going on right now
  const panels = new Map(); // open "add their reply" boxes, so typing isn't lost when the board changes
  const edits = new Map(); // messages the person changed by hand
  const drafts = new Map(); // messages the AI wrote

  const save = () => { if (!mine && !saveBoard(board)) toast("This browser won't save your board. Keep this tab open."); };
  const set = (next) => { board = next; save(); draw(); };
  // Two things in the same moment would be impossible to put in order, so the clock always moves forward.
  let lastTick = 0;
  const tick = () => (lastTick = Math.max(Date.now(), lastTick + 1));
  const deadline = () => {
    if (!board.replyIn || mine) return null; // how many days a dealer gets to answer
    const d = new Date();
    d.setDate(d.getDate() + board.replyIn);
    d.setHours(17, 0, 0, 0);
    return d.getTime();
  };
  // Everyone gets the next face nobody has had yet.
  const nextLook = () => Math.max(-1, ...board.dealers.map(lookOf)) + 1;
  const newDealer = (d, i = 0) => ({ id: crypto.randomUUID?.() ?? `d${Date.now()}${Math.random()}`, offers: [], asks: [], look: nextLook() + i, ...d });

  const top = h("div");
  const form = h("div");
  const ai = h("div");
  const status = h("div", { "aria-live": "polite" });
  const list = h("div", { class: "people", role: "group", "aria-label": "Dealers" });
  const talk = h("div", { class: "talk" });
  const find = h("div", { class: "stack" });
  // The form and the dealer search fold away once there are dealers to talk to.
  const setup = h("details", { class: "setup", open: !board.dealers.length }, h("summary", { onclick: () => setTimeout(() => { if (setup.open && setup.getBoundingClientRect().top < 0) setup.scrollIntoView(); }) }, "The car, more dealers and AI"), form, find, ai);
  const layout = h("div", { class: "chat" }, h("div", { class: "side" }, list, setup), h("div", { class: "stage" }, status, talk));
  fill(root, top, layout);

  // ---------- The example ----------

  function startDemo() {
    if (mine) return;
    running?.abort();
    mine = board;
    board = { ...emptyBoard(), want: { ...SAMPLE_WANT }, dealers: DEMO_DEALERS.map((name, look) => newDealer({ name, look })), demo: 0 };
    picked = null;
    setup.open = false;
    [panels, edits, drafts].forEach((m) => m.clear());
    drawAll();
  }
  function endDemo() {
    board = mine;
    mine = null;
    picked = null;
    setup.open = !board.dealers.length;
    [panels, edits, drafts].forEach((m) => m.clear());
    drawAll();
  }
  function nextStep() {
    const step = DEMO_STEPS[board.demo];
    let next = { ...board, demo: board.demo + 1 };
    if (step.send) picked = readBoard(board).todo[0].dealer.id;
    if (step.send) for (const r of readBoard(board).todo) next = markAsked(next, r.dealer.id, { ...askFor(r), at: tick() });
    else {
      const d = board.dealers[step.from];
      picked = d.id;
      next = takeReply(next, d, readReply(step.text, { lastQuote: d.offers.at(-1)?.quote, want: board.want }), step.text);
    }
    set(next);
    if (!step.send) top.querySelector("#demo-said").textContent = `${board.dealers[step.from].name} says: ${step.text}`;
    // On a phone, bring what they just said into view.
    talk.querySelector(".history > :last-child")?.scrollIntoView({ block: "nearest" });
  }
  const stepName = () => {
    const step = DEMO_STEPS[board.demo];
    if (!step) return null;
    if (step.send) { const n = readBoard(board).todo.length; return `Send ${n === 1 ? "1 message" : `${n} messages`}`; }
    return `See what ${board.dealers[step.from].name} says`;
  };

  function takeReply(b, dealer, read, text, written = true) {
    if (read.type === "offer") return addOffer(b, dealer.id, read.quote, { at: tick(), text, written });
    const answered = markReplied(b, dealer.id, tick(), text, read.type === "out");
    return read.type === "out" ? markOut(answered, dealer.id) : answered;
  }

  // ---------- The car ----------

  function drawForm() {
    const w = board.want;
    if (mine) {
      return fill(form, h("section", { class: "card" }, h("h2", {}, "The car (made up)"),
        h("p", {}, `A ${carName(w)} with ${w.packages}.`), h("p", {}, `${w.months} month lease, ${w.miles.toLocaleString("en-US")} miles a year, ${w.taxRate}% tax.`),
        h("p", { class: "hint" }, "“All in” adds up every payment and what's due at signing, then splits it over the months. That's what makes the offers fair to compare.")));
    }
    const changed = () => { save(); draw(); };
    const input = (key, label, { number = false, hint = "", wide = false, ...rest } = {}) => {
      const id = newId();
      return h("div", { class: `field${wide ? " wide" : ""}` }, h("label", { for: id }, label),
        h("input", { id, type: "text", autocomplete: "off", ...(number ? { inputmode: "decimal" } : {}), value: w[key] ?? "", placeholder: hint, oninput: (e) => { w[key] = number ? parse(e.target.value) : e.target.value.trim(); changed(); }, ...rest }));
    };
    const radio = newId();
    const kind = (value, label) => h("label", {}, h("input", { type: "radio", name: radio, checked: w.kind === value, onchange: () => { w.kind = value; save(); drawForm(); draw(); form.querySelector(".pick input:checked").focus(); } }), h("span", {}, label));
    const dayId = newId();
    fill(form, h("section", { class: "card" }, h("h2", {}, "1. The car you want"),
      h("div", { class: "pick", role: "radiogroup", "aria-label": "Lease or buy" }, kind("lease", "Lease"), kind("buy", "Buy")),
      h("div", { class: "fields" },
        input("year", "Year", { inputmode: "numeric", hint: "2027" }), input("make", "Make", { hint: "Toyota" }), input("model", "Model", { hint: "RAV4" }), input("trim", "Trim", { hint: "XLE" }),
        input("packages", "Packages and must-haves", { hint: "cold weather package", wide: true }), input("color", "Color", { hint: "any" }),
        w.kind !== "buy" && input("months", "Months", { number: true }), w.kind !== "buy" && input("miles", "Miles a year", { number: true }), w.kind !== "buy" && input("taxRate", "Your tax rate, %", { number: true, hint: "8" }),
        input("zip", "ZIP code", { inputmode: "numeric", maxlength: 5 }), input("radius", "How far you'd drive, miles", { number: true }), input("name", "First name for messages", { hint: "optional" }),
        h("div", { class: "field" }, h("label", { for: dayId }, "Ask for an answer in"), h("select", { id: dayId, onchange: (e) => { board.replyIn = Number(e.target.value); save(); draw(); } }, ...[[1, "1 day"], [2, "2 days"], [3, "3 days"], [0, "No deadline"]].map(([v, t]) => h("option", { value: v, selected: v === board.replyIn }, t))))),
      // Shown until the first dealer is added.
      h("button", { class: "next-step", onclick: () => { const go = find.querySelector(".look-up"); go.closest(".card").scrollIntoView(); go.click(); } }, "Next: find dealers near me")));
  }

  // ---------- The AI ----------

  function drawAi() {
    if (mine) return fill(ai);
    const key = loadKey();
    const id = newId();
    const keep = newId();
    const box = h("input", { id, type: "password", autocomplete: "off", spellcheck: "false", placeholder: "sk-ant-..." });
    const keepBox = h("input", { id: keep, type: "checkbox", checked: keyIsKept() });
    const turnOn = () => {
      const k = box.value.trim();
      if (!k) return toast("Paste your key first");
      saveKey(k, keepBox.checked);
      if (!loadKey()) return toast("This browser won't hold on to the key. Try a normal window.");
      keyChanged();
    };
    fill(ai, h("section", { class: "card ai" }, h("h2", {}, key ? "AI agent: on" : "Let Claude do it all"),
      key
        ? [h("p", {}, "Claude can find dealers, read replies and photos, and write the next message. You still send everything yourself."),
          h("button", { onclick: () => { running?.abort(); saveKey("", false); keyChanged(); } }, "Turn off and forget my key")]
        : [h("p", {}, "This page is free and doesn't need AI. If you already have Claude, add the free plugin and Claude runs the whole thing: it sends the messages you approve, reads the replies and keeps the bidding going. There's no key to set up and no credits to buy."),
          h("ol", { class: "steps" }, h("li", {}, "In the Claude app, open Customize, then Plugins."), h("li", {}, "Choose Add, then Add marketplace, and paste ", h("b", {}, `github.com/${REPO}`)), h("li", {}, "Tell Claude which car you want and how far you'd drive.")),
          h("div", { class: "row small" }, h("button", { onclick: () => copyText(`https://github.com/${REPO}`) }, "Copy the address"), h("a", { class: "button", href: `https://github.com/${REPO}#the-claude-plugin`, target: "_blank", rel: "noopener" }, "More about the plugin")),
          h("details", {}, h("summary", {}, "Advanced: use a Claude API key here"),
            h("p", {}, "With a key, Claude also reads messy replies and photos on this page, and picks the next move."),
            h("div", { class: "field wide" }, h("label", { for: id }, "Claude API key"), box),
            h("label", { class: "check", for: keep }, keepBox, "Remember it on this device (skip this on a shared computer)"),
            h("button", { class: "main", onclick: turnOn }, "Turn on the AI"),
            h("p", { class: "hint" }, "Get a key in the ", h("a", { href: "https://platform.claude.com/settings/keys", target: "_blank", rel: "noopener" }, "Claude Console"), ". It's separate from a Claude subscription, and Anthropic bills you for what you use. The key goes only to Claude, straight from this browser."))]));
  }

  function keyChanged() { panels.forEach((p) => p.redraw()); drawAll(); }

  // Run one AI job, and show what it's doing while the person waits.
  async function work(place, job) {
    if (running) return toast("Claude is still on the last job");
    const line = h("span", {}, "Claude is reading");
    running = new AbortController();
    fill(place, h("p", { class: "busy", role: "status" }, line, h("button", { class: "link", onclick: () => running?.abort() }, "Stop")));
    try {
      const { handleReply, findDealers } = await import("./ai.js").catch(() => { throw new Error("The AI part didn't load. Reload the page and try again."); });
      const result = await job({ handleReply, findDealers }, { key: loadKey(), signal: running.signal, onStep: (t) => { line.textContent = t; } });
      fill(place);
      return result;
    } catch (e) {
      fill(place, h("p", { class: "problem", role: "alert" }, e.message));
      return null;
    } finally { running = null; }
  }
  const costLine = (spent) => `About ${spent < 0.01 ? "1 cent or less" : `$${spent.toFixed(2)}`} on your key.`;

  // ---------- Status ----------

  // The best offer the other dealers have. A message Claude wrote is only good while this stays the same.
  const bestOther = (id) => Math.min(...readBoard(board).rows.filter((r) => r.best && !r.dealer.out && r.dealer.id !== id).map((r) => r.best.score));
  const lastWord = (r) => Math.max(r.offers.at(-1)?.at ?? 0, r.dealer.repliedAt ?? 0);
  function draftFor(r) {
    const draft = drafts.get(r.dealer.id);
    if (!draft) return null;
    draft.heard ??= lastWord(r);
    if (draft.heard === lastWord(r) && draft.best === bestOther(r.dealer.id)) return draft;
    drafts.delete(r.dealer.id);
    toast(`The offers changed, so the message Claude wrote for ${r.dealer.name} was replaced`);
    return null;
  }

  function askFor(r) {
    const now = readBoard(board);
    const replyBy = deadline();
    const dealer = r.dealer.unnamed ? "" : r.dealer.name;
    if (r.state === "incomplete") return { kind: "missing", beat: null, replyBy, text: missingMessage(board.want, r.latest.why, { dealer }) };
    if (r.state === "again") return { kind: "again", beat: null, replyBy, text: againMessage(board.want, { dealer }) };
    if (now.leader && now.leader.dealer.id !== r.dealer.id) return { kind: "beat", beat: now.leader.best.score, replyBy, text: beatMessage(board.want, now.leader.best, { dealer, own: r.latest?.quote, replyBy }) };
    return { kind: "first", beat: null, replyBy, text: firstMessage(board.want, { dealer, replyBy, listed: board.deals.find((d) => d.mention) }) };
  }

  function drawTop() {
    fill(top, mine
      ? h("div", { class: "card demo" }, h("p", {}, h("b", {}, "This is an example. "), "The dealers, the car and the prices are made up."), h("div", { class: "row", id: "demo-row" }), h("p", { class: "sr", id: "demo-said", "aria-live": "polite" }))
      : h("div", { class: "card intro crowd" }, h("div", { class: "lineup", "aria-hidden": "true" }, face(4, "happy"), face(5, "worried"), face(6, "worried"), face(7, "out")),
        h("p", { class: "big" }, "Ask every dealer to beat the best offer, until nobody can"),
        h("p", {}, "Find dealers near you, send the first message, and paste in what they say. The board compares every offer on one all-in number and writes the next message."),
        h("div", { class: "row" }, h("button", { class: "main", onclick: startDemo }, "Watch an example"),
          h("a", { class: "button", href: `https://github.com/${REPO}#the-claude-plugin`, target: "_blank", rel: "noopener" }, "Have Claude run it all (plugin)"))));
  }

  function drawStatus(now) {
    if (mine) {
      const name = stepName();
      const row = top.querySelector("#demo-row");
      const had = row.contains(document.activeElement);
      fill(row, name && h("button", { class: "main", onclick: nextStep }, name), h("button", { onclick: endDemo }, name ? "Stop" : "Start my own"));
      if (had) row.firstElementChild.focus();
    }
    if (!board.dealers.length) return fill(status);
    const { leader, todo, waiting, rounds, done, alone } = now;
    const unit = board.want.kind === "buy" ? " out the door" : " a month, all in";
    const title = done ? "Nobody can beat this deal"
      : alone ? "One offer so far. Add more dealers to get a better one"
      : todo.length ? `${todo.length} ${todo.length === 1 ? "message" : "messages"} to send`
      : waiting.length ? `Waiting for ${listOf(waiting.map((r) => r.dealer.name))}`
      : "No offers yet";
    fill(status, h("section", { class: `score${done ? " done" : ""}` },
      h("div", {}, h("p", { class: "label" }, rounds ? `Round ${rounds}` : "Getting first offers"), h("h2", {}, title)),
      leader && h("div", { class: "best" }, h("p", { class: "price" }, money(leader.best.score), h("small", {}, unit)), h("p", {}, `${leader.dealer.name}: ${offerLine(leader.best.quote)}`)),
      done && finish(leader)));
  }

  function finish(leader) {
    const id = newId();
    const box = h("textarea", { id, class: "message", rows: 12 });
    const text = acceptMessage(board.want, leader.best, { dealer: leader.dealer.unnamed ? "" : leader.dealer.name });
    const edit = edits.get("accept");
    box.value = edit?.from === text ? edit.text : text;
    box.addEventListener("input", () => edits.set("accept", { from: text, text: box.value }));
    return h("details", { open: wantsIt, ontoggle: (e) => { wantsIt = e.target.open; } }, h("summary", {}, "I want this deal"), h("label", { for: id }, "Send this only if you're ready to take it"), box,
      h("div", { class: "row" }, h("button", { class: "main", onclick: () => copyText(box.value, box) }, "Copy the message")),
      h("p", { class: "hint" }, "When the paperwork comes, compare it on the Before you sign page."));
  }

  // ---------- Dealers ----------

  function drawDealers(now) {
    const rows = [...now.rows].sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || (a.best?.score ?? 1e12) - (b.best?.score ?? 1e12));
    layout.classList.toggle("empty", !rows.length);
    if (!rows.length) setup.open = true;
    if (!rows.some((r) => r.dealer.id === picked)) picked = (rows.find((r) => now.todo.includes(r)) ?? rows[0])?.dealer.id ?? null;
    const focused = list.contains(document.activeElement);
    fill(list, rows.map((r) => person(r, now)));
    if (focused) list.querySelector('[aria-pressed="true"]')?.focus();
    const open = rows.find((r) => r.dealer.id === picked);
    fill(talk, open && conversation(open));
  }

  const lookOf = (d) => d.look ?? board.dealers.indexOf(d);

  // One dealer in the list, with a face that shows how the bidding is going for them.
  const person = (r) => h("button", { class: `person ${r.state}`, "aria-pressed": String(r.dealer.id === picked), onclick: () => { picked = r.dealer.id; lastSent = null; draw(); } },
    face(lookOf(r.dealer), MOOD[r.state]),
    h("span", { class: "name" }, r.dealer.name, " "), h("span", { class: "state" }, STATES[r.state], " "),
    h("span", { class: "amount" }, r.state === "out" ? "" : r.best ? money(r.best.score) : ""));

  // Everything said so far, oldest first.
  function history(r) {
    const d = r.dealer;
    const all = [
      ...(d.asks ?? []).map((a) => ({ at: a.at, el: () => h("p", { class: "bubble mine" }, a.text || "You wrote to them.") })),
      ...(d.talks ?? []).map((t) => ({ at: t.at, el: () => [h("p", { class: "bubble" }, t.text), pen(spotTactics(t.text)[0]?.means ?? (t.out ? "They're out!" : /\d/.test(t.text) ? "That's not a full offer yet." : "No numbers in that one."))] })),
      ...r.offers.map((o) => ({ at: o.at, el: () => [h("p", { class: "bubble" }, o.text || (o.score !== null ? offerLine(o.quote) : "They sent a quote.")), pen(offerNote(r, o))] })),
    ].sort((a, b) => a.at - b.at).map((x) => [x.el()].flat());
    const old = all.slice(0, -4);
    return h("div", { class: "history" }, old.length ? h("details", { open: showOld === d.id, ontoggle: (e) => { if (e.target.isConnected) showOld = e.target.open ? d.id : null; } }, h("summary", {}, `Earlier messages (${old.length})`), ...old.flat()) : null, ...all.slice(-4).flat());
  }
  const pen = (text) => h("p", { class: "pen" }, text);
  const offerNote = (r, o) => {
    if (o.gone) return "This offer is gone.";
    if (o.score === null) return `Can't compare this yet: ${listOf(o.why)}.`;
    const all = `${money(o.score)}${board.want.kind === "buy" ? " out the door" : " a month, all in"}`;
    return r.state === "leading" && o.at === r.best.at ? `${all}. Best so far!` : `That's ${all}.`;
  };

  // The open chat: what was said, and the next message ready to go.
  function conversation(r) {
    const d = r.dealer;
    const newest = r.offers.at(-1);
    const el = h("article", { class: `conv ${r.state}`, "aria-label": d.name },
      h("div", { class: "conv-head" }, face(lookOf(d), MOOD[r.state]),
        h("div", {}, d.unnamed && !mine ? rename(d) : h("h3", {}, d.name), h("p", { class: "hint" }, [r.state === "out" ? `Out: ${d.outReason ?? "can't beat it"}` : STATES[r.state], d.address ? null : d.city].filter(Boolean).join(", ")))),
      (d.address || d.phone) && h("p", { class: "hint where" }, d.address && h("a", { href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${d.name}, ${d.address}`)}`, target: "_blank", rel: "noopener" }, d.address), d.phone && h("a", { href: `tel:${d.phone.replace(/\D/g, "")}` }, d.phone)),
      history(r),
      r.state === "waiting" && r.lastAsk.replyBy && h("p", { class: "hint" }, `You asked for an answer by ${new Date(r.lastAsk.replyBy).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric" })}.`));
    if (mine) return el;
    const draft = draftFor(r);
    if (draft || ["new", "incomplete", "again", "ask"].includes(r.state)) el.append(message(r, draft));
    if (panels.has(d.id)) el.append(panels.get(d.id).el);
    else {
      el.append(h("div", { class: "row" },
        h("button", { class: r.state === "waiting" ? "main" : "", onclick: () => { panels.set(d.id, replyPanel(d)); draw(); panels.get(d.id).focus(); } }, r.lastAsk || newest ? "Add their reply" : "Add a quote from them"),
        r.best && h("button", { onclick: () => onCheck(withTaxRate(board, r.best.quote)) }, "Check for padding"),
        r.state === "leading" && h("button", { onclick: () => set(markGone(board, d.id)) }, "This offer is gone"),
        r.state === "out" ? h("button", { onclick: () => set(markIn(board, d.id)) }, "Bring back") : r.state !== "new" && h("button", { onclick: () => set(markOut(board, d.id, "you ended it")) }, "Done with them"),
        !r.lastAsk && h("button", { onclick: () => { panels.get(d.id)?.stop(); [panels, edits, drafts].forEach((m) => m.delete(d.id)); set(removeDealer(board, d.id)); } }, "Remove")));
    }
    return el;
  }

  // A quote sent over from the first page has no dealer yet, so ask for the name right on the card.
  const rename = (d) => h("input", { type: "text", class: "rename", placeholder: `${d.name} (type the name)`, "aria-label": `Name of ${d.name}`, onchange: (e) => {
    const name = e.target.value.trim();
    if (!name) return;
    board = { ...board, dealers: board.dealers.map((x) => (x.id === d.id ? { ...x, name, unnamed: false } : x)) };
    save();
    // Pressing a button is what ends the typing, so leave the buttons alone until that press is over.
    const later = () => {
      if (held) return setTimeout(later, 100);
      const at = [...talk.querySelectorAll("input, textarea, a, button")].indexOf(document.activeElement);
      draw();
      if (at > 0) talk.querySelectorAll("input, textarea, a, button")[at - 1]?.focus();
    };
    setTimeout(later, 300);
  } });
  addEventListener("pointerdown", () => { held = true; }, true);
  for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => { held = false; }, true);

  // The next message for one dealer, ready to copy or send.
  function message(r, draft) {
    const d = r.dealer;
    const ask = draft ? { ...askFor(r), text: draft.message, ...(draft.asksToBeat && r.state !== "leading" ? {} : { kind: "push", beat: null }) } : askFor(r);
    const edit = edits.get(d.id);
    const box = h("textarea", { class: "message", rows: 9, "aria-label": `Message to ${d.name}`, oninput: (e) => { edits.set(d.id, { from: ask.text, text: e.target.value }); link(); } });
    // Keep what the person typed, unless the deal behind the message has changed.
    box.value = edit?.from === ask.text ? edit.text : ask.text;
    const mail = d.email && h("a", { class: "button" }, "Open in email");
    const link = () => mail && (mail.href = `mailto:${encodeURIComponent(d.email)}?subject=${encodeURIComponent(`${carName(board.want)} ${board.want.kind === "buy" ? "price" : "lease"} quote`)}&body=${encodeURIComponent(box.value)}`);
    link();
    const page = d.contactPage || d.website;
    return h("div", { class: "next me" },
      draft && h("div", { class: "why" }, h("p", {}, h("b", {}, draft.move)), h("p", {}, draft.why), draft.watchOut && h("p", { class: "problem" }, `Watch out: ${draft.watchOut}`), draft.ifTheySayNo && h("p", { class: "hint" }, `If they say no: ${draft.ifTheySayNo}`), h("p", { class: "hint" }, costLine(draft.spent))),
      box,
      !d.email && page && h("p", { class: "hint" }, "We don't have an email for them. Copy this into the contact form on their site."),
      h("div", { class: "row end" },
        h("button", { class: "main", onclick: () => copyText(box.value, box) }, "Copy"), mail,
        page && h("a", { class: "button", href: page, target: "_blank", rel: "noopener" }, d.contactPage ? "Open their form" : "Open their site"),
        h("button", { onclick: (e) => { if (again(e)) return; edits.delete(d.id); drafts.delete(d.id); picked = null; set(markAsked(board, d.id, { ...ask, text: box.value, at: tick() })); } }, "I sent it"),
        draft && h("button", { class: "link", onclick: () => { drafts.delete(d.id); draw(); } }, "Drop this draft")));
  }

  // The second press of a double click lands on the next dealer's button. Ignore it.
  function again(e) {
    const before = lastSent;
    lastSent = e;
    return e.detail > 0 && before && e.timeStamp - before.timeStamp < 500 && Math.abs(e.clientX - before.clientX) < 8 && Math.abs(e.clientY - before.clientY) < 8;
  }

  function replyPanel(d) {
    const id = newId();
    const box = h("textarea", { id, rows: 6, placeholder: "Paste their email, text or quote", spellcheck: "false" });
    const out = h("div", { "aria-live": "polite" });
    let job = null; // the AI job this panel started
    const stop = () => { if (job && job === running) job.abort(); };
    const close = () => { stop(); panels.delete(d.id); draw(); };
    const current = () => board.dealers.find((x) => x.id === d.id);
    const finishWith = (read, written) => { const next = takeReply(board, d, read, newPart(box.value), written); panels.delete(d.id); set(next); };

    function preview(read, { note = "", done } = {}) {
      const heard = spotTactics(newPart(box.value));
      const wid = newId();
      const written = h("input", { type: "checkbox", id: wid, checked: true });
      const editor = read.type === "offer" ? quoteForm(read.quote, { onChange: () => {}, heading: `What ${d.name} offered`, small: true }) : null;
      const finish = (as) => { done?.(); finishWith(as, written.checked); };
      const asOffer = () => preview({ type: "offer", quote: { addons: [], ...read.quote, kind: board.want.kind } }, { done });
      fill(out,
        read.type === "offer" && [h("p", { class: "hint" }, note || "Check the numbers, then save."), editor.el,
          h("label", { class: "check", for: wid }, written, "I have this in writing"),
          h("button", { class: "main", onclick: () => finish({ type: "offer", quote: editor.get() }) }, "Save this offer")],
        read.type === "out" && [h("p", {}, "They say they can't beat it."), h("div", { class: "row" }, h("button", { class: "main", onclick: () => finish(read) }, "Mark them out"), h("button", { onclick: asOffer }, "No, this is an offer"))],
        read.type === "talk" && [h("p", {}, "There's no offer in this message."), h("div", { class: "row" }, h("button", { class: "main", onclick: () => finish(read) }, "Save it as an answer"), h("button", { onclick: asOffer }, "Type the numbers in"))],
        heard.map(tactic));
    }

    const read = () => {
      if (!box.value.trim()) return toast("Paste their reply first");
      const r = readReply(box.value, { lastQuote: current().offers.at(-1)?.quote, want: board.want });
      preview(r, { note: r.kept.length ? "Their message left some numbers out, so I kept them from their last quote. Check them, then save." : "" });
    };
    const photoId = newId();
    const photo = h("input", { id: photoId, type: "file", accept: "image/*" });
    const withClaude = async () => {
      const file = photo.files[0];
      if (!box.value.trim() && !file) return toast("Paste their reply or add a photo first");
      let image = null;
      if (file) try { image = await (await import("./photo.js")).readPhoto(file); } catch { return toast("This browser can't open that photo. Try a JPG or a screenshot."); }
      const best = bestOther(d.id);
      const result = await work(out, (tools, common) => { job = running; return tools.handleReply({ ...common, text: newPart(box.value), image, want: board.want, board, dealerId: d.id }); });
      if (!result) return;
      const done = () => drafts.set(d.id, { ...result.reply, spent: result.spent, best });
      preview(result, { note: "Claude read these numbers. Check them against the quote, then save to see the reply it wrote.", done });
    };
    const extra = h("div");
    const row = h("div", { class: "row small" });
    const redraw = () => {
      const key = loadKey();
      fill(extra, key && h("div", { class: "field wide" }, h("label", { for: photoId }, "Or a photo of the quote"), photo));
      fill(row, key && h("button", { class: "main", onclick: withClaude }, "Read it with Claude"), h("button", { class: key ? "" : "main", onclick: read }, key ? "Read it without AI" : "Read it"), h("button", { onclick: close }, "Cancel"));
    };
    redraw();
    const el = h("div", { class: "reply" }, h("label", { for: id }, `What did ${d.name} say?`), box, extra, row, out);
    return { el, redraw, stop, focus: () => box.focus() };
  }

  // ---------- Finding dealers and listed deals ----------

  let byHand = false; // is "Add one yourself" open?

  function drawFind() {
    if (mine) return fill(find);
    const fields = { name: "", email: "", website: "" };
    const boxes = {};
    const input = (key, label, hint) => { const id = newId(); return h("div", { class: "field wide" }, h("label", { for: id }, label), (boxes[key] = h("input", { id, type: "text", autocomplete: "off", placeholder: hint, oninput: (e) => { fields[key] = e.target.value.trim(); }, onkeydown: (e) => { if (e.key === "Enter") add(); } }))); };
    const add = () => {
      if (!fields.name) { toast("Add the dealer's name"); return boxes.name.focus(); }
      const website = fields.website ? web(fields.website) : null;
      if (fields.website && !website) return toast("That website doesn't look right");
      set({ ...board, dealers: [...board.dealers, newDealer({ name: fields.name, email: fields.email, website })] });
      drawFind();
      find.querySelector(".by-hand input").focus();
    };
    const place = h("div");
    const w = () => board.want;
    const search = (what) => {
      if (!w().make) { toast("Fill in the make first"); return; }
      const near = w().zip ? ` near ${w().zip}` : " near me";
      const url = what === "map" ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${w().make} dealer${near}`)}`
        : `https://www.google.com/search?q=${encodeURIComponent(`${carName(w())} ${w().kind === "buy" ? "price offers" : "lease deals"}${near}`)}`;
      window.open(url, "_blank", "noopener");
    };
    const ask = async () => {
      if (!w().make || !w().model || !/^\d{5}$/.test(w().zip ?? "")) return toast("Fill in the make, model and a 5-digit ZIP code first");
      const result = await work(place, (tools, common) => tools.findDealers({ ...common, want: w(), known: board.dealers.map((d) => d.name) }));
      if (!result) return;
      const have = new Set(board.dealers.map((d) => d.name.toLowerCase()));
      const fresh = result.dealers.filter((d) => { const n = d.name.toLowerCase(); return !have.has(n) && have.add(n); });
      set({ ...board, dealers: [...board.dealers, ...fresh.map(newDealer)], deals: [...board.deals, ...result.deals.filter((x) => !board.deals.some((y) => y.url === x.url))] });
      drawFind();
      find.querySelector(".found").replaceChildren(h("p", {}, result.note), h("p", { class: "hint" }, `Check each one before you write to it. ${costLine(result.spent)}`));
    };
    const results = h("div", { class: "results-near", "aria-live": "polite" });
    // Look up the nearest dealers in the list that comes with the page.
    const lookUp = async () => {
      let near, date;
      fill(results, h("p", { class: "busy" }, "Looking"));
      try { [near, date] = await Promise.all([findNearby(w()), listDate().catch(() => null)]); } catch (e) { return fill(results, h("p", { class: "problem", role: "alert" }, e.message)); }
      const has = new Set(board.dealers.map((d) => d.name.toLowerCase()));
      const fresh = near.filter((d) => !has.has(d.name.toLowerCase()));
      const miles = w().radius || 50;
      if (!fresh.length) return fill(results, h("p", {}, near.length ? "Every dealer we know of in that area is already on your board." : `We found no ${w().make} dealers within ${miles} miles. Try a bigger distance.`));
      // Asking eight is plenty. More than that is a lot of replies to keep up with.
      const ticks = new Map(fresh.map((d, i) => [d, i < 8]));
      const button = h("button", { class: "main", onclick: () => {
        const chosen = fresh.filter((d) => ticks.get(d));
        set({ ...board, dealers: [...board.dealers, ...chosen.map(({ miles: away, ...d }, i) => newDealer(d, i))] });
        drawFind();
        status.scrollIntoView({ block: "center" });
      } });
      const more = fresh.length > 10 && h("button", { class: "link", onclick: () => { results.querySelector(".nearby").classList.add("all"); more.remove(); } }, `Show ${fresh.length - 10} more`);
      const count = () => { const n = [...ticks.values()].filter(Boolean).length; button.textContent = n ? `Add ${n === 1 ? "this dealer" : `these ${n} dealers`}` : "Tick at least one"; button.disabled = !n; };
      count();
      fill(results, h("p", {}, h("b", {}, `${fresh.length} ${w().make} ${fresh.length === 1 ? "dealer" : "dealers"} within ${miles} miles`)),
        h("div", { class: "nearby", role: "group", "aria-label": "Dealers near you" }, fresh.map((d) => { const id = newId(); return h("div", { class: "finding know" },
          h("input", { id, type: "checkbox", checked: ticks.get(d), onchange: (e) => { ticks.set(d, e.target.checked); count(); } }),
          h("label", { for: id }, h("b", {}, d.name), h("span", {}, `${Math.max(1, Math.round(d.miles))} miles. ${d.address}`), h("span", {}, [d.phone, d.email, !d.email && !d.website && "phone only"].filter(Boolean).join(", "))),
          d.website && h("a", { href: d.website, target: "_blank", rel: "noopener" }, "Site")); })),
        h("div", { class: "row" }, button, more),
        h("p", { class: "hint" }, "From ", h("a", { href: "https://overturemaps.org", target: "_blank", rel: "noopener" }, "Overture Maps"), `${date ? `, list updated ${date}` : ""}. Some may have moved or closed, so check their site before you write.`));
    };
    const dealBoxes = { title: "", detail: "", url: "" };
    const dealInput = (key, label, hint) => { const id = newId(); return h("div", { class: "field wide" }, h("label", { for: id }, label), h("input", { id, type: "text", placeholder: hint, oninput: (e) => { dealBoxes[key] = e.target.value.trim(); } })); };
    let sure = false;

    fill(find,
      h("section", { class: "card" }, h("h2", {}, "2. Find dealers"),
        h("p", {}, "We look up the dealers in your area, with their address, phone and website. Then you get a message for each one, ready to send."),
        h("button", { class: "main look-up", onclick: lookUp }, "Find dealers near me"), results,
        loadKey() ? h("button", { onclick: ask }, "Find dealers and deals with Claude") : null, place, h("div", { class: "found" }),
        h("details", { class: "by-hand", open: byHand, ontoggle: (e) => { byHand = e.target.open; } }, h("summary", {}, "Add one yourself"),
        h("div", { class: "row small" }, h("button", { onclick: () => search("map") }, "Look on a map")),
        h("div", { class: "fields" }, input("name", "Dealer's name", "Main Street Motors"), input("email", "Email", "optional"), input("website", "Website or contact form", "optional")),
        h("button", { onclick: add }, "Add dealer"))),
      h("section", { class: "card" }, h("h2", {}, "Deals you found online"), h("p", { class: "hint" }, "Tick one and your first messages will ask dealers to match it. Ads often leave out fees or need rebates you may not get, so an ad never counts as an offer here."),
        h("div", { class: "row small" }, h("button", { onclick: () => search("web") }, "Search for listed deals")),
        board.deals.map((deal) => { const id = newId(); return h("div", { class: "finding know" }, h("input", { id, type: "checkbox", checked: !!deal.mention, onchange: (e) => { const on = e.target.checked; set({ ...board, deals: board.deals.map((x) => ({ ...x, mention: on && x === deal })) }); drawFind(); } }), h("label", { for: id }, h("b", {}, deal.title), h("span", {}, [deal.detail, deal.date].filter(Boolean).join(". "))), deal.url && h("a", { href: deal.url, target: "_blank", rel: "noopener" }, "Open")); }),
        h("details", {}, h("summary", {}, "Add one"), dealInput("title", "What is it?", "RAV4 XLE lease special"), dealInput("detail", "The numbers", "$299 a month, $2,999 due, 36 months"), dealInput("url", "Link", "optional"),
          h("button", { onclick: () => { if (!dealBoxes.title) return toast("Say what the deal is"); const url = dealBoxes.url ? web(dealBoxes.url) : null; if (dealBoxes.url && !url) return toast("That link doesn't look right"); set({ ...board, deals: [...board.deals, { ...dealBoxes, url }] }); drawFind(); } }, "Add deal"))),
      board.dealers.length || board.deals.length ? h("button", { class: "link", onclick: (e) => { if (!sure) { sure = true; e.target.textContent = "Tap again to erase every dealer and offer"; return; } running?.abort(); [panels, edits, drafts].forEach((m) => m.clear()); board = { ...emptyBoard(), want: board.want, replyIn: board.replyIn }; setup.open = true; save(); drawAll(); } }, "Start over") : null);
  }

  function draw() {
    const now = readBoard(board);
    drawStatus(now);
    drawDealers(now);
  }
  function drawAll() { drawTop(); drawForm(); drawAi(); drawFind(); draw(); }
  drawAll();
  // A reply deadline can pass while the page is open, so look again now and then, but never while someone is typing.
  setInterval(() => { if (!running && !mine && !root.contains(document.activeElement)) draw(); }, 60000);

  return {
    startDemo,
    // Never the made-up offers, even while the example is playing.
    bestQuote: () => { const own = mine ?? board; const best = readBoard(own).leader?.best; return best ? withTaxRate(own, best.quote) : null; },
    // A quote checked on the first page joins the board as a real offer.
    addChecked(quote, written) {
      if (mine) endDemo();
      const fits = !board.dealers.length;
      if (fits) board.want = { ...board.want, kind: quote.kind, ...(quote.kind === "lease" ? { months: quote.months ?? board.want.months, miles: quote.miles ?? board.want.miles, taxRate: quote.taxRate ?? board.want.taxRate } : {}) };
      const dealer = newDealer({ name: `Dealer ${board.dealers.length + 1}`, unnamed: true });
      board = addOffer({ ...board, dealers: [...board.dealers, dealer] }, dealer.id, quote, { at: tick(), written });
      save();
      picked = dealer.id;
      setup.open = true;
      drawAll();
      toast("Added. Now add the other dealers");
    },
  };
}
