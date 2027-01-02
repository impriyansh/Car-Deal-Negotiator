// Opens the built page in a real browser and uses it like a person would.
// Run `npm run build` first. It needs Playwright and its Chromium browser.
// It uses Chromium. Set BROWSER=webkit to use the engine behind Safari, which lays some things out differently.
// Claude is replaced by canned answers here, so this never spends money.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { layoutProblems } from "./layout.mjs";

const engine = process.env.BROWSER || "chromium";
const browserType = createRequire(import.meta.url)("playwright")[engine];
const PORT = 4187;
const URL = `http://127.0.0.1:${PORT}/`;
const shots = process.env.SHOTS; // a folder to save pictures in, if you want them

const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { stdio: ["pipe", "ignore", "inherit"] });
let up = false;
for (let i = 0; i < 50 && !up; i++) up = await fetch(URL).then(() => true, () => new Promise((r) => setTimeout(r, 100, false)));
if (!up) { console.log("The page didn't start. Run `npm run build` first."); server.kill(); process.exit(1); }

const browser = await browserType.launch();
const problems = [];
let failed = 0;
const only = process.argv[2]; // part of a name, to run just those checks
const running = [];

// Every check gets its own clean browser window, so they can all run at once.
const check = (name, size, steps) => { if (!only || name.includes(only)) running.push(run(name, size, steps)); };
async function run(name, size, steps) {
  const context = await browser.newContext({ viewport: size, ...(engine === "chromium" ? { permissions: ["clipboard-read", "clipboard-write"] } : {}) });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/status of 401/.test(m.text())) problems.push(`${name}: ${m.text()}`); });
  // Nothing may leave the page unless a check says so.
  await context.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { problems.push(`${name}: asked for ${r.request().url()}`); return r.abort(); });
  try {
    await page.goto(URL);
    await steps(page, context);
    if (shots) await page.screenshot({ path: `${shots}/${name.replace(/\W+/g, "-")}.png`, fullPage: true });
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}\n      ${e.message.split("\n").slice(0, 6).join("\n      ")}`);
    if (shots) await page.screenshot({ path: `${shots}/failed-${name.replace(/\W+/g, "-")}.png`, fullPage: true });
  }
  await context.close();
}

const phone = { width: 375, height: 720 };
const wide = { width: 1280, height: 800 };
const click = (page, name) => page.getByRole("button", { name, exact: true }).first().click();
const tab = (page, name) => page.getByRole("tab", { name }).click();
const sees = (page, text) => page.getByText(text).first().waitFor();

const unfold = (page) => page.locator(".setup").evaluate((d) => { d.open = true; });
async function addDealer(page, name, extra = {}) {
  await unfold(page);
  await page.locator(".by-hand").evaluate((d) => { d.open = true; });
  await page.getByLabel("Dealer's name").fill(name);
  if (extra.email) await page.getByLabel("Email", { exact: true }).fill(extra.email);
  if (extra.site) await page.getByLabel("Website or contact form").fill(extra.site);
  await click(page, "Add dealer");
}
// Open one dealer's chat, and hand it back.
async function dealer(page, name) {
  await page.getByRole("group", { name: "Dealers" }).getByRole("button", { name: new RegExp(`^${name}`) }).click();
  return page.getByRole("article", { name });
}
async function reply(page, name, text) {
  const card = await dealer(page, name);
  await card.getByRole("button", { name: /Add (their reply|a quote)/ }).click();
  await card.getByLabel(`What did ${name} say?`).fill(text);
  await card.getByRole("button", { name: /^Read it/ }).last().click();
  await card.getByRole("button", { name: /Save this offer|Mark them out|Save it as an answer/ }).click();
}

// ---------- No sideways scrolling, no squeezed or overlapping words, and buttons big enough to tap ----------
async function fits(page, where) {
  const wider = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(wider <= 0, `${where} is ${wider}px too wide`);
  const small = await page.evaluate(() => [...document.querySelectorAll("button:not(.link):not(.x), a.button")].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 43).map((b) => b.textContent));
  assert.deepEqual(small, [], `${where} has small buttons`);
  assert.deepEqual(await page.evaluate(layoutProblems), [], `${where} has words that don't fit`);
}
for (const width of [320, 375, 430, 768, 1024, 1440]) {
  check(`fits at ${width}`, { width, height: 800 }, async (page) => {
    await fits(page, "first page");
    await tab(page, "Make dealers compete"); await fits(page, "empty board"); await tab(page, "Check a quote");
    await click(page, "Try a sample lease"); await fits(page, "lease");
    await click(page, "Try a sample purchase"); await fits(page, "purchase");
    await page.getByLabel("Paste a dealer's quote").fill("Lease 36 months, 10,000 miles per year, $500 a month including tax, $2,000 due at signing"); await click(page, "Check this quote");
    await click(page, "Make other dealers beat this"); await fits(page, "board with one offer");
    await addDealer(page, "A dealer with a very long name that goes on and on of Springfield", { email: "sales.department.with.a.long.address@example.com", site: "example.com/contact" });
    await fits(page, "board with dealers");
    await click(page, "Watch an example"); await fits(page, "example");
    for (let step = 1; await page.locator("#demo-row .main").count(); step++) { await page.locator("#demo-row .main").click(); await fits(page, `example, step ${step}`); }
    await tab(page, "Before you sign"); await fits(page, "before you sign");
    await page.getByLabel("The final paperwork").first().fill("36 months, 10,000 miles per year\nMonthly payment: $589 including tax\nTotal due at signing: $2,000\nFabric protection: $399");
    await page.getByRole("button", { name: "Read it" }).last().click(); await fits(page, "the final paperwork");
    await click(page, "Use my best offer"); await fits(page, "the finished comparison");
  });
}

// ---------- Checking a quote ----------
check("lease check and reply", phone, async (page) => {
  await click(page, "Try a sample lease");
  await sees(page, "What this lease really costs");
  await sees(page, /If they say yes/);
  const box = page.getByLabel("Your reply");
  const before = await box.inputValue();
  assert.match(before, /Paint protection/);
  await page.getByLabel(/Paint protection: \$995/).uncheck();
  assert.doesNotMatch(await box.inputValue(), /Paint protection/);
  await page.getByLabel(/ready to go ahead/).check();
  assert.match(await box.inputValue(), /ready to move forward/);
  await click(page, "Copy the reply");
  // Safari copies fine but never lets a test read the clipboard back.
  if (engine === "chromium") assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await box.inputValue());
});
check("editing a number changes the answer", wide, async (page) => {
  await click(page, "Try a sample lease");
  const price = () => page.locator(".verdict .price").textContent();
  const was = await price();
  await page.getByLabel("Monthly payment").fill("650");
  assert.notEqual(await price(), was);
  assert.equal(await page.getByLabel("Monthly payment").evaluate((e) => e === document.activeElement), true, "typing keeps its place");
});
check("nonsense, blanks and code in a quote are harmless", phone, async (page) => {
  const box = page.getByLabel("Paste a dealer's quote");
  await box.fill("hello there");
  await click(page, "Check this quote");
  await sees(page, /couldn't find any numbers/);
  await box.fill("MSRP: $40,000\nSelling price: $39,000\n<img src=x onerror=alert(1)> package: $500");
  await click(page, "Check this quote");
  assert.equal(await page.locator("main img").count(), 0);
  await click(page, "Type the numbers in myself");
  await sees(page, "Add the numbers to see what it really costs");
});

check("my own words and the red notes stay when I open more lines", phone, async (page) => {
  await click(page, "Try a sample lease");
  await page.getByLabel("Your reply").fill("My own words");
  await click(page, "Show every line");
  assert.equal(await page.getByLabel("Your reply").inputValue(), "My own words");
  const notes = await page.locator(".quote .pen").count();
  await click(page, "+ Add a dealer extra");
  assert.equal(await page.locator(".quote .pen").count(), notes);
});
check("the quote can be read on a small laptop", { width: 980, height: 800 }, async (page) => {
  await click(page, "Try a sample lease");
  const narrow = await page.locator(".quote .line label").evaluateAll((els) => els.filter((el) => el.getBoundingClientRect().width < 120).length);
  assert.equal(narrow, 0);
});

// ---------- The bidding board ----------
check("quick and double presses do what you'd expect", wide, async (page) => {
  await page.locator("#quote-text").fill("36 months, 10,000 miles per year, $500 a month including tax, $2,000 due at signing");
  await click(page, "Check this quote");
  await click(page, "Make other dealers beat this");
  // Typing a name and pressing a button straight away does both.
  await page.getByLabel("Name of Dealer 1").fill("South");
  await click(page, "This offer is gone");
  await page.locator(".person", { hasText: "South" }).waitFor();
  await sees(page, "This offer is gone.");
  for (const n of ["A", "B", "C"]) await addDealer(page, n);
  await (await dealer(page, "A")).getByRole("button", { name: "I sent it" }).dblclick();
  assert.equal(await page.locator(".person.waiting").count(), 1, "only the first one is marked as sent");
  assert.equal(new Set(await page.locator(".person .face").evaluateAll((els) => els.map((el) => el.innerHTML))).size, 4, "everyone has their own face");
});
check("a long link doesn't widen the page, and removing the last dealer brings the form back", phone, async (page) => {
  await tab(page, "Make dealers compete");
  await addDealer(page, "Solo");
  await reply(page, "Solo", `See https://solo.example/${"a".repeat(120)}`);
  await fits(page, "a long link");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await tab(page, "Make dealers compete");
  await addDealer(page, "Solo");
  await page.locator(".setup > summary").click();
  await click(page, "Remove");
  await page.getByRole("button", { name: "Find dealers near me", exact: true }).waitFor();
});
check("the example plays to the end and gives back my own board", phone, async (page) => {
  await tab(page, "Make dealers compete");
  await addDealer(page, "My Dealer");
  await click(page, "Watch an example");
  for (let i = 0; i < 40 && await page.locator("#demo-row .main").count(); i++) await page.locator("#demo-row .main").click();
  await sees(page, "Nobody can beat this deal");
  await page.reload();
  await (await dealer(page, "My Dealer")).waitFor();
});
check("a real bidding war by hand", wide, async (page) => {
  await tab(page, "Make dealers compete");
  for (const [k, v] of [["Make", "Toyota"], ["Model", "RAV4"], ["Your tax rate, %", "8"]]) await page.getByLabel(k, { exact: true }).fill(v);
  await addDealer(page, "North", { email: "sales@north.example" });
  await addDealer(page, "South", { site: "south.example/contact" });
  assert.match(await (await dealer(page, "North")).getByLabel("Message to North").inputValue(), /Toyota RAV4/);
  assert.match(await (await dealer(page, "North")).getByRole("link", { name: "Open in email" }).getAttribute("href"), /^mailto:sales%40north.example\?subject=Toyota/);
  assert.equal(await (await dealer(page, "South")).getByRole("link", { name: "Open their site" }).getAttribute("href"), "https://south.example/contact");
  for (const n of ["North", "South"]) await (await dealer(page, n)).getByRole("button", { name: "I sent it" }).click();
  await sees(page, "Waiting for North and South");
  await reply(page, "North", "36 months, 10,000 miles per year\nMonthly payment: $500 including tax\nTotal due at signing: $2,000");
  const ask = (await dealer(page, "South")).getByLabel("Message to South");
  assert.match(await ask.inputValue(), /\$500 a month/);
  assert.doesNotMatch(await ask.inputValue(), /North/, "never names the other dealer");
  await (await dealer(page, "South")).getByRole("button", { name: "I sent it" }).click();
  await reply(page, "South", "36 months, 10k miles, $470/mo including tax, $2,000 due at signing");
  assert.match(await (await dealer(page, "North")).getByLabel("Message to North").inputValue(), /\$470 a month/);
  await (await dealer(page, "North")).getByRole("button", { name: "I sent it" }).click();
  await reply(page, "North", "Sorry, we can't beat that.");
  await sees(page, "Nobody can beat this deal");
  await page.reload();
  await sees(page, "Nobody can beat this deal");
  await dealer(page, "South");
  await click(page, "This offer is gone");
  await sees(page, /^North: \$500 a month/);
  await reply(page, "South", "36 months, 10k miles, $470/mo including tax, $2,000 due at signing");
  await tab(page, "Before you sign");
  await click(page, "Use my best offer");
  await page.getByLabel("The final paperwork").first().fill("36 months, 10,000 miles per year\nMonthly payment: $489 including tax\nTotal due at signing: $2,000\nFabric protection: $399");
  await page.getByRole("button", { name: "Read it" }).last().click();
  await sees(page, "2 lines need an answer before you sign");
});
check("a made-up quote never reaches a real dealer, and a spoken one isn't called written", phone, async (page) => {
  await click(page, "Try a sample lease");
  assert.equal(await page.getByRole("button", { name: "Make other dealers beat this" }).count(), 0);
  await page.getByLabel("Paste a dealer's quote").fill("36 months, 10,000 miles per year, $500 a month including tax, $2,000 due at signing");
  await click(page, "Check this quote");
  await page.getByLabel("I have this quote in writing").uncheck();
  await click(page, "Make other dealers beat this");
  await addDealer(page, "North");
  await dealer(page, "North");
  const text = await page.getByLabel("Message to North").inputValue();
  assert.match(text, /\$500 a month/);
  assert.doesNotMatch(text, /in writing/);
});
check("a refused beat can still be typed in as a lease offer", phone, async (page) => {
  await tab(page, "Make dealers compete");
  await addDealer(page, "North");
  await click(page, "Add a quote from them");
  await page.getByLabel("What did North say?").fill("Sorry, we can't beat $555 a month including tax");
  await click(page, "Read it");
  await click(page, "No, this is an offer");
  await (await dealer(page, "North")).getByLabel("Total due at signing").waitFor();
});
check("a dealer's quote opened from the board leads back to it", wide, async (page) => {
  await tab(page, "Make dealers compete");
  await addDealer(page, "North");
  await reply(page, "North", "36 months, 10k miles, $470/mo including tax, $2,000 due at signing");
  await dealer(page, "North");
  await click(page, "Check for padding");
  assert.equal(await page.getByRole("button", { name: "Make other dealers beat this" }).count(), 0);
  await click(page, "Back to the dealers");
  await sees(page, /North/);
});
check("a down payment survives a switch between lease and buy", wide, async (page) => {
  await page.getByLabel("Paste a dealer's quote").fill("36 months, 10,000 miles per year, $500 a month including tax, $3,000 down");
  await click(page, "Check this quote");
  const filled = () => page.locator("input").evaluateAll((all) => all.some((i) => i.value.replace(",", "") === "3000"));
  assert.ok(await filled());
  for (const kind of ["Buy", "Lease"]) {
    await page.locator("#view-check .pick label", { hasText: kind }).click();
    assert.ok(await filled(), kind);
    assert.ok(await page.evaluate(() => document.activeElement.matches("#view-check .pick input:checked")), "focus stays put");
  }
});
check("the privacy page opens and fits", phone, async (page) => {
  await page.getByRole("link", { name: "Privacy" }).click();
  await page.getByRole("heading", { name: "Privacy", exact: true }).waitFor();
  await fits(page, "privacy");
});
check("the page says what to do after the car is filled in", wide, async (page) => {
  await tab(page, "Make dealers compete");
  await page.getByLabel("Make", { exact: true }).fill("Toyota");
  const height = (label) => page.getByLabel(label, { exact: true }).evaluate((el) => Math.round(el.getBoundingClientRect().height));
  assert.ok(Math.abs(await height("Ask for an answer in") - await height("Make")) <= 2, "the menu is as tall as the other fields");
  await click(page, "Next: find dealers near me");
  await sees(page, "Fill in your 5-digit ZIP code first.");
  await addDealer(page, "North");
  assert.equal(await page.getByRole("button", { name: "Next: find dealers near me" }).isVisible(), false);
  await sees(page, "1 message to send");
});
for (const size of [phone, wide]) check(`finds dealers near a ZIP code without a key, at ${size.width}`, size, async (page) => {
  await tab(page, "Make dealers compete");
  for (const [k, v] of [["Make", "Audi"], ["Model", "A5"], ["ZIP code", "98104"]]) await page.getByLabel(k, { exact: true }).fill(v);
  await click(page, "Next: find dealers near me");
  await sees(page, /Audi dealers within 50 miles/);
  await fits(page, "the list of dealers");
  const all = await page.locator(".nearby input").count();
  assert.ok(all >= 3);
  await page.locator(".nearby input").last().uncheck();
  await click(page, `Add these ${all - 1} dealers`);
  assert.equal(await page.locator(".person").count(), all - 1);
  await sees(page, `${all - 1} messages to send`);
  await dealer(page, "Audi Bellevue");
  await sees(page, /1533 120th Ave NE, Bellevue, WA 98005/);
  await sees(page, "(425) 249-7388");
  await fits(page, "a dealer from the list");
  await unfold(page);
  await click(page, "Find dealers near me");
  await sees(page, "1 Audi dealer within 50 miles");
  await page.getByLabel("Make", { exact: true }).fill("Tesla");
  await click(page, "Find dealers near me");
  await sees(page, /set price/);
});
check("keyboard moves between the tabs", wide, async (page) => {
  await page.getByRole("tab", { name: "Check a quote" }).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getByRole("tab", { name: "Make dealers compete" }).getAttribute("aria-selected"), "true");
});
check("works when the browser won't save anything", phone, async (page) => {
  await page.addInitScript(() => { for (const k of ["localStorage", "sessionStorage"]) Object.defineProperty(window, k, { get() { throw new Error("blocked"); } }); });
  await page.reload();
  await tab(page, "Make dealers compete");
  await addDealer(page, "North");
  await (await dealer(page, "North")).waitFor();
});

// ---------- The AI, with canned answers ----------
const message = (content, stop_reason) => ({ id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-6", content, stop_reason, stop_sequence: null, usage: { input_tokens: 2000, output_tokens: 500 } });
const use = (id, name, input) => ({ type: "tool_use", id, name, input });
async function fakeClaude(context, answers) {
  const sent = [];
  await context.route("https://api.anthropic.com/**", (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    sent.push({ headers: req.headers(), body: req.postDataJSON() });
    const a = answers[sent.length - 1];
    return route.fulfill({ status: a?.status ?? 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify(a?.body ?? a) });
  });
  return sent;
}
async function turnOnAi(page) {
  await tab(page, "Make dealers compete");
  await page.getByText("Advanced: use a Claude API key here").click();
  await page.getByLabel("Claude API key").fill("sk-ant-test");
  await click(page, "Turn on the AI");
  await sees(page, "AI agent: on");
}
check("Claude reads a reply and writes the next message", wide, async (page, context) => {
  const sent = await fakeClaude(context, [
    message([use("a", "save_offer", { kind: "lease", numbers: [["months", 36], ["miles", 10000], ["monthly", 480], ["dueAtSigning", 2000], ["taxRate", 8]].map(([name, value]) => ({ name, value })), paymentTax: "included", addons: [] })], "tool_use"),
    message([use("b", "write_reply", { move: "Ask for the missing numbers", why: "You can't check the rate yet.", message: "Hi, could you send the money factor?", ifTheySayNo: "Ask another dealer.", watchOut: "", asksToBeat: false, dealerIsOut: false })], "tool_use"),
    message([{ type: "text", text: "Done." }], "end_turn"),
  ]);
  await turnOnAi(page);
  await addDealer(page, "North");
  await (await dealer(page, "North")).getByRole("button", { name: "I sent it" }).click();
  await (await dealer(page, "North")).getByRole("button", { name: "Add their reply" }).click();
  await page.getByLabel("What did North say?").fill("480 w/ tax, 2k drive off, 36/10");
  await click(page, "Read it with Claude");
  await click(page, "Save this offer");
  await sees(page, "Ask for the missing numbers");
  assert.equal(await page.getByLabel("Message to North").inputValue(), "Hi, could you send the money factor?");
  // Another dealer's better offer makes that message out of date.
  await addDealer(page, "South");
  await reply(page, "South", "36 months, 10k miles, $440/mo including tax, $2,000 due at signing");
  assert.match(await (await dealer(page, "North")).getByLabel("Message to North").inputValue(), /\$440 a month/);
  assert.equal(sent.length, 3);
  assert.equal(sent[0].headers.authorization ?? sent[0].headers["x-api-key"], "Bearer sk-ant-test");
  assert.equal(sent[0].body.model, "claude-opus-5-6");
  assert.match(JSON.stringify(sent[1].body.messages), /allIn/, "our own math goes back to Claude");
  assert.ok(sent[0].body.tools.every((t) => t.strict && t.input_schema.additionalProperties === false));
  assert.equal(await page.evaluate(() => localStorage.getItem("car-deal-negotiator-key")), null, "the key isn't kept unless asked");
});
check("Claude finds dealers and listed deals", phone, async (page, context) => {
  await fakeClaude(context, [
    message([use("a", "add_dealers", { dealers: [{ name: "East Toyota", city: "Springfield", website: "https://east.example", contactPage: "javascript:alert(1)", email: "not an email", phone: "" }, { name: "North", city: "", website: "", contactPage: "", email: "", phone: "" }] }), use("b", "add_listed_deals", { deals: [{ title: "Lease special", detail: "$299 a month", url: "https://ads.example/1", date: "" }, { title: "Bad link", detail: "", url: "javascript:alert(1)", date: "" }] })], "tool_use"),
    message([{ type: "text", text: "I found one more dealer." }], "end_turn"),
  ]);
  await turnOnAi(page);
  await addDealer(page, "North");
  for (const [k, v] of [["Make", "Toyota"], ["Model", "RAV4"], ["ZIP code", "62701"]]) await page.getByLabel(k, { exact: true }).fill(v);
  await click(page, "Find dealers and deals with Claude");
  await sees(page, "I found one more dealer.");
  assert.equal(await page.locator(".person").count(), 2, "no dealer is added twice");
  assert.equal(await page.locator('a[href^="javascript"]').count(), 0);
  await page.getByLabel(/Lease special/).check();
  await dealer(page, "East Toyota");
  assert.match(await page.getByLabel("Message to East Toyota").inputValue(), /\$299 a month \(https:\/\/ads.example\/1\)/);
});
check("a wrong key gets a plain answer", phone, async (page, context) => {
  await fakeClaude(context, [{ status: 401, body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } }]);
  await turnOnAi(page);
  await addDealer(page, "North");
  await (await dealer(page, "North")).getByRole("button", { name: "Add a quote from them" }).click();
  await page.getByLabel("What did North say?").fill("$500 a month");
  await click(page, "Read it with Claude");
  await sees(page, /didn't accept that key/);
  await click(page, "Turn off and forget my key");
  assert.equal(await page.getByRole("button", { name: "Read it with Claude" }).count(), 0);
});

await Promise.all(running);
await browser.close();
server.kill();
for (const p of problems) console.log(`PROBLEM  ${p}`);
console.log(failed || problems.length ? "Some checks failed" : "Everything passed");
process.exit(failed || problems.length ? 1 : 0);
