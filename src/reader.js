// Turns a dealer's message into numbers, using plain pattern matching.
// It won't catch every way of writing a quote, so the page always shows what
// it found and lets the person fix it.

const num = (s) => Number(String(s).replace(/[$,\s]/g, ""));
const round6 = (n) => Math.round(n * 1e6) / 1e6;

// Mail apps put the older messages under a reply. Those hold our own words and old numbers,
// so only read what's new.
export function newPart(text) {
  const all = String(text ?? "");
  const cut = all.search(/^[ \t>]*(?:On\b[^\n]{5,120}(?:\n[^\n]{0,120})?\bwrote:|-{2,} ?Original Message ?-{2,}|_{10,}\s*\n\s*From:|From:[^\n]+\n\s*(?:Sent|Date|To):)/im);
  const top = cut > 0 ? all.slice(0, cut) : all;
  const mine = top.split("\n").filter((line) => !/^\s*>/.test(line)).join("\n").trim();
  return mine || all.trim();
}

// A dollar amount: $1,234.56 or 1,234 or 589
const MONEY = String.raw`\$?\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)`;

// The words dealers use for each number. The order matters: the first match wins,
// so the more exact names come first.
const LABELS = [
  ["skip", /\b(?:first|1st|last|final|balloon)(?: month'?s?)?(?: monthly)? payment\b/],
  ["skip", /\b(subtotal|total (?:of )?(?:your |all |base )*(?:monthly )?payments|adjusted cap(?:italized)? cost|net cap(?:italized)? cost|gross cap(?:italized)? cost|purchase option(?: price)?|option to purchase|amount financed|depreciation|rent charge)\b/],
  ["outTheDoor", /\b(out[- ]the[- ]door(?: price| total)?|otd(?: price| total)?|total (?:cash )?price|drive[- ]?out(?: price)?)\b/],
  ["dueAtSigning", /\b(total due at signing|due (?:at|on|upon) (?:lease )?(?:signing|inception|delivery)|drive[- ]?off(?: total)?|(?:cash|amount|total) due|out[- ]of[- ]pocket(?: at (?:lease )?signing)?|at (?:lease )?signing|das)\b/],
  ["down", /\b(cash down|down payment|cap(?:italized)? cost red(?:uction)?|ccr)\b/],
  ["monthlyTax", /\b(monthly (?:sales |use )?tax|tax per month)\b/],
  ["monthlyTotal", /\btotal (?:monthly )?payment\b/],
  ["monthly", /\b(monthly(?: lease)? payment|monthly|payment|per month)\b/],
  ["msrp", /\b(total msrp|msrp|sticker(?: price)?|list price)\b/],
  ["discount", /\b(dealer discount|discount|savings)\b/],
  ["rebates", /\b((?:lease |loyalty |conquest |college |military |customer |manufacturer |factory |bonus )*(?:rebates?|cash back|incentives?|lease cash|bonus cash|customer cash|loyalty|conquest))\b/],
  ["price", /\b(selling price|sale price|sales price|agreed(?: upon)? (?:price|value)|vehicle price|purchase price|internet price|your price|our price|cap(?:italized)? cost(?! red)|price)\b/],
  ["acqFee", /\b(acquisition(?: fee)?|acq\.?(?: fee)?|bank fee|lease fee)\b/],
  ["docFee", /\b(doc(?:ument(?:ation|ary)?)?\.?(?: (?:prep(?:aration)?|processing|service))?(?: fee| charge)?|processing fee|dealer fee)\b/],
  ["govFees", /\b((?:title|tag|tags|registration|license|licensing|dmv|plate|plates|government|state|tire|electronic filing|e-?filing|smog)(?:[ ,/&+]+(?:and )?(?:title|tags?|registration|reg|license|licensing|dmv|plates?|fees?|disposal))*)\b/],
  ["salesTax", /\b(sales tax|use tax|upfront tax|taxes|tax)\b/],
  ["down", /\bdown\b/],
  ["tradeOwed", /\b(?:(?:trade(?:[- ]?in)? )?(?:loan )?pay[- ]?off|owed on (?:your |the )?trade|negative equity)\b/],
  ["tradeIn", /\b(trade[- ]?in(?: value| credit| equity)?|trade)\b/],
  ["total", /\b(?:grand )?total\b(?!\s+[a-z_])/],
  // "$2,999 due", when nothing clearer was said.
  ["dueAtSigning", /(?<!\bbalance )\bdue\b(?! (?:on|by|before|date|the|each|every))/],
];

// Extras that dealers often put on a quote. All of them are optional to buy.
const EXTRAS = /\b(nitrogen|etch(?:ing)?|tint|paint protection|protection (?:package|pkg|plan)|sealant|ceramic|fabric|scotch ?gard|clear bra|ppf|lojack|gps|tracker|tracking|anti[- ]?theft|theft|alarm|key (?:replacement|protection)|wheel locks?|all[- ]weather mats?|floor mats?|mud ?guards?|door edge|pinstripes?|gap(?: insurance| coverage| waiver)?|(?:extended |service )?warranty|service contract|maintenance(?: plan)?|wear(?: and tear| & tear)?(?: coverage| protection)?|tire (?:and|&) wheel|dealer prep|prep fee|reconditioning|recon|market adjustment|adm|additional dealer markup|addendum|appearance (?:package|pkg)|accessor(?:y|ies)|brake[- ]?(?:wrap|light|pulse)|pulse|vip package|desert package|window film)\b/;

// A dealer's extra rarely costs this much, so a bigger number is something else, such as the car.
const TOO_MUCH = 10000;
const MARKUP = /market adjustment|\badm\b|markup|addendum/;

// Every dollar amount in a piece of text. Percents, miles, months and years are not money.
function amountsIn(text) {
  const all = [...text.matchAll(new RegExp(String.raw`([-(]\s*)?(?<![\d.,%])${MONEY}(?!\s?%|\d|[a-z])`, "gi"))]
    .filter((m) => {
      const [before, after] = [text.slice(0, m.index), text.slice(m.index + m[0].length)];
      if (/^[-\s]?(?:miles?|mi|years?|yrs?|months?|mos?)\b/i.test(after)) return false;
      if (m[0].includes("$")) return true;
      // A plain number can also be a day, a year, a count of days or a credit score.
      if (num(m[2]) < 20 || /^(?:\s*(?:hours?|hrs?|days?|weeks?|minutes?|of (?:each|every|the)|\+|(?:or (?:higher|better|above) )?credit|fico)|[/:]\d)/i.test(after)) return false;
      if (/(?:\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*|\b(?:score|fico)(?: (?:of|is|over|above))?\s*:?\s*)$/i.test(before)) return false;
      const year = /^(?:19|20)\d\d$/.test(m[2]);
      return !year || /^\s*(?:total |cash )?(?:due|down|das|drive|rebate|off\b|discount)/i.test(after) || /\b(?:due(?: at (?:lease )?signing)?|signing|down(?: payment)?|drive[- ]?off|rebates?|das|fee)\s*[:=-]?\s*(?:is |of )?\$?$/i.test(before);
    });
  // Next to a "$51,200", a plain "350" is a model name or a stock number.
  const clear = all.filter((m) => /[$,]/.test(m[0]));
  return clear.length ? clear : all;
}

// Every label in a piece of text, from left to right.
function labelsIn(text) {
  let left = text.toLowerCase();
  const labels = [];
  for (const [key, regex] of LABELS) {
    const m = left.match(regex);
    if (!m) continue;
    labels.push({ key, name: m[0], at: m.index, end: m.index + m[0].length });
    left = left.slice(0, m.index) + "_".repeat(m[0].length) + left.slice(m.index + m[0].length);
  }
  return labels.sort((a, b) => a.at - b.at);
}

const title = (s) => s.trim().replace(/^[-•*\d.)\s]+/, "").replace(/\s+/g, " ").replace(/^./, (c) => c.toUpperCase());

export function readQuote(text) {
  const q = { addons: [] };
  const unread = [];
  let t = ` ${String(text ?? "")} `.replace(/[\u2013\u2014\u2212]/g, "-").replace(/\u00a0/g, " ").replace(/[’‘]/g, "'").replace(/ {4,}/g, "   ");
  // "$42k" is money. So is "2k down".
  t = t.replace(/\$\s?(\d{1,3}(?:\.\d{1,2})?)\s?k\b/gi, (_, k) => `$${Math.round(Number(k) * 1000)}`)
    .replace(/(?<![\d.,/])(\d{1,3}(?:\.\d)?)\s?k(?=[ ]+(?:total )?(?:due|down|das|drive|otd|out the door|msrp))/gi, (_, k) => `$${Math.round(Number(k) * 1000)}`)
    // In a pasted table, the number sits in the next column: "MSRP | $46,800".
    .replace(/([a-z).])[ ]*(?:\||\t| {3,})[\s|]*(?=[-(]?\s?\$?\s?\d)/gi, "$1: ");

  // Take a number out of the text once we've read it, so nothing reads it twice.
  const take = (regex, save) => {
    t = t.replace(regex, (...m) => (save(...m) === false ? m[0] : " ; "));
  };
  const once = (key, value) => {
    if (q[key] !== undefined || !Number.isFinite(value)) return false;
    q[key] = value;
  };

  // Lines with a date, phone number, VIN or web address are not part of the math.
  take(/https?:\/\/\S+|\S+@\S+\.\w+/gi, () => {});
  take(/(?:\+?1[-. ])?\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/g, () => {});
  take(/\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-Z])[A-HJ-NPR-Z0-9]{17}\b/g, () => {});
  take(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, () => {});

  // ".00215", "MF: 0.00215", "money factor .00215"
  take(/(?:\b(?:money factor|mf|rate|factor)\b\s*(?:is|of|=|:|@|at)?\s*)?(?<![\d,$])0?\.(00\d{1,5})\b/gi, (_, d) => once("moneyFactor", Number(`0.${d}`)));
  // "residual 58%", "58% residual", "RV: 58%"
  take(/\b(?:residual(?: value)?|rv)\b\s*(?:is|of|=|:|@|at)?\s*(\d{2}(?:\.\d{1,2})?)\s?%/gi, (_, d) => once("residualPct", Number(d)));
  take(/(\d{2}(?:\.\d{1,2})?)\s?%\s*(?:residual|rv)\b/gi, (_, d) => once("residualPct", Number(d)));
  take(new RegExp(String.raw`\bresidual(?: value)?\b\s*(?:is|of|=|:|@|at)?\s*${MONEY}`, "gi"), (_, d) => {
    if (num(d) < 1000) return false;
    q.residualDollars = num(d);
  });
  // "8.875% tax", "tax rate 8.875%"
  take(/(\d{1,2}(?:\.\d{1,4})?)\s?%\s*(?:sales )?tax\b/gi, (_, d) => once("taxRate", Number(d)));
  take(/\b(?:sales )?tax(?: rate)?\b\s*(?:is|of|=|:|@|at|\()?\s*(\d{1,2}(?:\.\d{1,4})?)\s?%\)?/gi, (_, d) => once("taxRate", Number(d)));

  // Dealers also advertise rates and terms that aren't part of this quote, so weigh up every one
  // we find. The best is next to the payment. Ads and service plans come last.
  const best = (key, regex, rate) => {
    let top = null;
    for (const m of t.matchAll(regex)) {
      const [before, after] = [t.slice(0, m.index).split("\n").pop(), t.slice(m.index + m[0].length).split("\n")[0]];
      const line = before + m[0] + after;
      let points = rate(before, after, m[0]);
      if (/\$\s?[\d,.]+\s*(?:\/|per|a)\s*mo|monthly payment|\bpayment (?:of|is)\b/i.test(line)) points += 2;
      if (/\b(?:specials?|advertised|as low as|ask (?:me |us )?about|qualified|available|promo\w*)\b/i.test(line)) points -= 2;
      if (!top || points > top.points) top = { points, value: Number(m.slice(1).find((x) => x !== undefined)) };
    }
    if (top && top.points > -4) once(key, top.value);
    take(regex, () => {});
  };
  // "6.9% APR", "APR: 6.9%", "72 months at 6.9%", "6.9% for 72 months"
  best("apr", /(\d{1,2}(?:\.\d{1,3})?)\s?%\s*(?:apr|interest|financing)\b|\b(?:apr|interest(?: rate)?|rate)\b\s*(?:is|of|=|:|@|at)?\s*(\d{1,2}(?:\.\d{1,3})?)\s?%|(?<=\b\d{2}\s?(?:months?|mos?)\.?\s*(?:@|at)\s*)(\d{1,2}(?:\.\d{1,3})?)\s?%|(\d{1,2}(?:\.\d{1,3})?)\s?%(?=\s*(?:for|over|x|\/)\s*\d{2}\s*(?:months?|mos?)\b)/gi,
    (before, after, all) => (/financing/i.test(all) ? -1 : 0));

  // "36/10", "36 months / 10k", "39 mo"
  take(/\b(24|27|30|33|36|39|42|48)\s*(?:mo(?:nths?|s)?\.?)?\s*\/\s*(7\.5|7,500|7500|10|12|15|10,000|12,000|15,000|10000|12000|15000)\s*k?\b(?:\s*(?:miles?|mi)\b)?(?:\s*(?:per|\/|a)\s*(?:year|yr))?/gi, (_, m, k) => {
    once("months", Number(m));
    const miles = num(k);
    once("miles", miles < 100 ? miles * 1000 : miles);
  });
  take(/\b(\d{1,2},?\d{3})\s*(?:miles?|mi)\b\.?\s*(?:(?:per|\/|a)\s*(?:year|yr)|annual(?:ly)?|yearly)/gi, (_, k) => once("miles", num(k)));
  // A used car's odometer or a warranty also has miles. A yearly allowance is a round number.
  take(/\b(?:annual (?:miles|mileage)|(?:miles|mileage)(?: allowance)?(?:\s*(?:per|\/|a)\s*(?:year|yr))?)\s*[:=]?\s*(\d{1,2},?\d{3}|\d{1,2}(?:\.5)?\s?k)\b/gi, (_, k) => {
    const miles = /k$/i.test(k) ? parseFloat(k) * 1000 : num(k);
    return miles >= 5000 && miles <= 30000 && miles % 500 === 0 ? once("miles", miles) : false;
  });
  take(/(?<![\d/])(?<!year ?\/ ?)(?<!yr ?\/ ?)\b(\d{1,2}(?:\.\d)?)\s?k\b(?! (?:for|on|toward))\s*(?:(?:miles?|mi)\b)?\.?(?:\s*(?:per|\/|a)\s*(?:year|yr))?(?![- ]*(?:bumper|powertrain|warranty|service|factory|limited|basic|oil))/gi, (whole, k) => (/y/i.test(whole) || [7.5, 10, 12, 15, 18, 20].includes(Number(k)) ? once("miles", Number(k) * 1000) : false));
  best("months", /\b(?:number of (?:monthly )?(?:payments|months)|months|(?:monthly |lease )payments)\b\s*[:=]\s*(\d{2})\b(?!,?\d)|\b(?:lease term|term|length)\b\s*[:=]?\s*(\d{2})\b|\b(\d{2})\s*[- ]?\s*(?:months?|mos?|mths?)\b\.?/gi, (before, after, all) => {
    const extra = /^[^.,;$]{0,30}\b(?:maintenance|warranty|roadside|service|siriusxm|satellite|subscription|coverage)\b/i.test(after) || /\b(?:maintenance|warranty|roadside|service plan|subscription|coverage)\b[^.;$]{0,15}$/i.test(before);
    return (extra ? -5 : 0) + (/^\s*(?:lease|term|loan)\b/i.test(after) || /[a-z]\s*[:=]?\s*\d+$/i.test(all) ? 2 : 0) + (/financing for\s*$/i.test(before) ? -1 : 0);
  });

  // "$589/mo + tax", "$589 a month plus tax", "payment of $589 including tax"
  const hasTax = (after) => {
    if (/^[\s.,(]*tax(?:es)?\s*(?:is |are )?(?:incl|in\b)/i.test(after)) return true;
    if (/^[\s.,(]*tax(?:es)?\s*(?:is |are )?(?:extra|not incl|additional|on top)/i.test(after)) return false;
    if (/^[\s.,(]*(?:\+|plus|before|excluding|excl\.?|not including|w\/o|without)\s*(?:sales )?tax/i.test(after)) return false;
    if (/^[\s.,(]*(?:incl(?:uding|udes|\.)?|with|w\/|after)\s*(?:sales |all )?tax/i.test(after)) return true;
    return undefined;
  };
  const taxNote = (after) => { q.monthlyHasTax = hasTax(after) ?? q.monthlyHasTax; if (q.monthlyHasTax === undefined) delete q.monthlyHasTax; };

  let sure = false; // did the price come from a line that says "selling price"?
  const save = (key, amount, name = "") => {
    if (key === "skip") return;
    if (key === "rebates" || key === "govFees") q[key] = (q[key] ?? 0) + amount;
    else if (key === "price" && !sure && /sell|sale|agreed/.test(name)) { sure = true; q.price = amount; }
    else return once(key, amount);
  };
  // "Price includes $1,395 destination" and "could be worth up to $5,000" aren't the price or the trade-in.
  const notThis = (key, between) => (["price", "msrp"].includes(key) && /\binclud|\bincl\b/i.test(between)) || (key === "tradeIn" && /\b(?:up to|could|might|may)\b/i.test(between));
  // Extras they took off, and discounts on extras, aren't charges.
  const notCharged = (line, m) => /\b(?:removed?|removing|waived?|waiving|no charge|free|took off|taken off|taking off|complimentary)\b/i.test(line) || (/^-[$\d]/.test(m[0]) && /(?:^|[\s:])$/.test(line.slice(0, m.index)));

  // "$3,500 off MSRP" is a discount, not a tiny MSRP.
  take(new RegExp(String.raw`\$\s?${MONEY.slice(6)}\s*(?:off|below|under)\s*(?:of )?(?:the )?(?:msrp|sticker|list)(?: price)?`, "gi"), (_, d) => { once("discount", num(d)); });
  // "$28,995 after $1,000 rebate" already has the rebate taken off.
  const REBATE = String.raw`(?:rebates?|incentives?|cash back|lease cash|bonus cash|customer cash|loyalty|conquest)`;
  t = t.replace(new RegExp(String.raw`(\$\s?[\d,.]+\s*\(?)(?:after|includes?|including|incl\.?|reflects|net of)\s+(?:all |the |a )?\$\s?[\d,.]+[^.\n;,)$]{0,30}?\b${REBATE}\b`, "gi"), "$1");
  const rebateIsIn = new RegExp(String.raw`\b(?:after|with|includes?|including|net of) (?:all )?${REBATE}[^:\n]{0,15}:\s*\$?\d`, "i").test(t);
  const addExtra = (name, fallback, price) => { if (price > 0) q.addons.push({ name: name && name.length <= 40 ? name : title(fallback), price }); };
  const isExtra = (extra, amount) => extra && (amount < TOO_MUCH || MARKUP.test(extra[0]));

  // Read the plain lines first: a name, then its number. The first name on the line is what the number is for,
  // so "Out-the-door price with tax: $37,420" is a total and not a tax.
  t = t.split("\n").map((line) => {
    const colon = line.match(/^(.*?):\s*[-(]?\s?\$?\s?\d/);
    let found = amountsIn(line);
    if (colon) {
      const inName = found.filter((m) => m.index + m[0].length <= colon[1].length);
      found = found.filter((m) => m.index + m[0].length > colon[1].length);
      if (inName.length && /,(?!\d{3})|;|\/|\b(?:per|a) month/i.test(colon[1])) return line;
    }
    if (found.length !== 1) return line;
    const [m] = found;
    const name = colon ? colon[1] : line.slice(0, m.index);
    const after = line.slice(m.index + m[0].length);
    if (name.includes(";")) return line;
    // "We're at $561 per month" and "$2,000 down" have the name after the number.
    if (!colon && /^\s*(?:\/|per\b|a month|due|down|otd|out\b|total|drive|das|off|rebate|discount|msrp|doc|in\b)/i.test(after)) return line;
    const labels = labelsIn(name);
    // "Monthly depreciation" and "Monthly rent charge" are only parts of the payment.
    const label = labels[0]?.key.startsWith("monthly") ? labels.find((l) => l.key === "skip") ?? labels[0] : labels[0];
    const extra = name.toLowerCase().match(EXTRAS);
    const amount = num(m[2]);
    if (isExtra(extra, amount) && (!label || extra.index <= label.at || !colon)) {
      if (!notCharged(line, m)) addExtra(title(name.replace(/[:=\-(]+\s*$/, "")), extra[0], amount);
      return ` ; ${after}`;
    }
    if (!label || (!colon && label.at > 15)) return line;
    if (!colon && notThis(label.key, name.slice(label.end))) return ` ; ${after}`;
    const saved = save(label.key, amount, label.name) !== false;
    if (label.key.startsWith("monthly")) {
      const rest = name.slice(label.end);
      const note = rest.search(/(?:\+|plus|before|excl|not incl|w\/|without|incl|with|after|tax)/i);
      const tax = hasTax(after) ?? (note >= 0 ? hasTax(rest.slice(note)) : undefined);
      if (saved && tax !== undefined) q.monthlyHasTax = tax;
      // The same payment again, now with the tax in it. Together they tell us the tax rate.
      else if (!saved && tax === true && q.monthlyHasTax === false && amount > q.monthly && amount < q.monthly * 1.15) q.taxRate ??= Math.round((amount / q.monthly - 1) * 1e5) / 1e3;
    }
    return ` ; ${after}`;
  }).join("\n");

  take(new RegExp(String.raw`(?<![\d,.])${MONEY}\s*(?:\/|per|a|each)\s*(?:mo(?:nth)?\b\.?)`, "gi"), (...m) => {
    const d = m[1];
    const [at, whole] = [m[m.length - 2], m[m.length - 1]];
    if (once("monthly", num(d)) === false) return false;
    taxNote(whole.slice(at + m[0].length));
  });
  // "$399+tax/mo", or just "$589 with tax". Only a payment is this small and still has tax to talk about.
  take(new RegExp(String.raw`(?<![\d,.])\$\s?(\d{3,4}(?:\.\d{1,2})?|\d,\d{3})(?=\s*(?:\+|plus|with|w\/|incl|before)[a-z]*\s*(?:sales )?tax\b(?! ?,? ?(?:title|ttl)))`, "gi"), (...m) => {
    const [at, whole] = [m[m.length - 2], m[m.length - 1]];
    // "$2,499 plus tax due at signing" isn't the payment.
    if (/^\s*(?:\+|plus)\s*(?:sales )?tax[^,.;\n]{0,10}\b(?:due|down|drive|at signing)\b/i.test(whole.slice(at + m[0].length))) return once("dueAtSigning", num(m[1]));
    // "Doc fee $150 plus tax" already has a name of its own.
    if (labelsIn(whole.slice(Math.max(0, at - 25), at).split(/[,;\n/]|\band\b/).pop()).length) return false;
    if (num(m[1]) > 2500 || once("monthly", num(m[1])) === false) return false;
    taxNote(whole.slice(at + m[0].length));
  });
  take(new RegExp(String.raw`(?<!\b(?:down|first|1st|last|final|balloon)(?: month'?s?)?(?: monthly)? )\b(?:monthly(?: lease)? payment|monthly|payment)\b(?! tax)[\s:=]*(?:is |of |would be |comes? to |at )?(?:\((.{1,14}?)\))?\s*[:=]?\s*${MONEY}`, "gi"), (...m) => {
    const [note, d] = [m[1], m[2]];
    const [at, whole] = [m[m.length - 2], m[m.length - 1]];
    if (num(d) < 50 || once("monthly", num(d)) === false) return false;
    if (note) taxNote(note);
    taxNote(whole.slice(at + m[0].length));
  });
  take(/(?:\+|plus|incl(?:uding|udes|\.)?|with|before)\s*(?:sales |all )?tax(?:es)?\b(?!\s*[:=]?\s*\$?\d)/gi, () => {});

  // Everything left is read one small piece at a time: a name and its number.
  const pieces = t.split(/\n|;|\||\t| {3,}|,(?!\d{3}\b)|\.(?=\s)|\band\b(?=[^\n]{0,40}\d)|\bwith\b/i);
  for (const piece of pieces) {
    const found = amountsIn(piece);
    if (!found.length) continue;
    const labels = labelsIn(piece);
    const extra = piece.toLowerCase().match(EXTRAS);
    const amount = num(found[found.length - 1][2]);
    // In "MSRP $46,800 includes floor mats", the number belongs to the MSRP.
    const taken = extra && labels.some((l) => l.end <= found[0].index) && extra.index > found[0].index;
    if (isExtra(extra, amount) && !taken) {
      if (notCharged(piece, found[found.length - 1])) continue;
      addExtra(title(piece.slice(0, found[0].index).replace(/[:=\-(]+\s*\$?\s*$/, "")), extra[0], amount);
      continue;
    }
    if (!labels.length) {
      const name = title(piece.slice(0, found[0].index).replace(/[:=\-(]+\s*\$?\s*$/, "")) || title(piece.slice(found[0].index + found[0][0].length).replace(/[).!?]+\s*$/, ""));
      if (found[0][0].includes("$") && name.length > 2 && name.length < 40) unread.push({ name, price: num(found[0][2]) });
      continue;
    }
    // "$3,000 due at signing" puts the number first; "MSRP $45,000" puts it last.
    const numberFirst = found[0].index < labels[0].at;
    const used = new Set();
    for (const label of labels) {
      const options = found.filter((m) => !used.has(m.index));
      const after = options.find((m) => m.index + m[0].length > label.end);
      const before = options.filter((m) => m.index < label.at).pop();
      const pick = numberFirst ? before ?? after : after ?? before;
      if (!pick) continue;
      used.add(pick.index);
      if (pick.index > label.end && notThis(label.key, piece.slice(label.end, pick.index))) continue;
      save(label.key, num(pick[2]), label.name);
    }
  }

  if (q.price === undefined && q.discount !== undefined && q.msrp) q.price = q.msrp - q.discount;
  delete q.discount;
  if (q.residualPct === undefined && q.residualDollars && q.msrp) q.residualPct = round6((q.residualDollars / q.msrp) * 100);
  delete q.residualDollars;
  if (rebateIsIn) delete q.rebates;
  // What's still owed on the old car comes off its value.
  if (q.tradeOwed !== undefined) q.tradeIn = (q.tradeIn ?? 0) - q.tradeOwed;
  delete q.tradeOwed;

  // Is it a lease or a purchase? A residual or a money factor means a lease, and a loan rate or an
  // out-the-door price means a purchase. After that, lease words settle it.
  const leaseWords = /\b(lease(?! specials?\b)|leasing|residual|money factor|mf|acquisition|due at signing|cap cost|drive[- ]?off)\b/i.test(text);
  const leased = q.moneyFactor !== undefined || q.residualPct !== undefined || /\b(?:\d{2}[- ]?(?:months?|mo)\.? lease|lease (?:term|payment|quote))\b/i.test(text);
  const bought = q.apr !== undefined || q.outTheDoor !== undefined;
  q.kind = leased || (!bought && (leaseWords || (q.miles && q.months) || (q.dueAtSigning !== undefined && q.monthly))) ? "lease" : "buy";
  // A bare "Total" is the out-the-door price on a purchase, as long as it's more than the car alone.
  if (q.kind === "buy" && q.outTheDoor === undefined && q.total > (q.price ?? 0)) q.outTheDoor = q.total;
  delete q.total;
  // Some worksheets list the payment, the tax on it, and the two added together.
  const tax = q.monthlyTax ?? (q.kind === "lease" && q.monthly && q.salesTax < Math.min(200, q.monthly * 0.15) ? q.salesTax : undefined);
  if (q.monthly && tax) {
    if (tax === q.salesTax) delete q.salesTax;
    if (!q.monthlyHasTax) {
      q.taxRate ??= Math.round((tax / q.monthly) * 1e5) / 1e3;
      q.monthlyHasTax = false;
    }
  }
  if (q.monthlyTotal && (!q.monthly || (q.monthlyTotal >= q.monthly && q.monthlyTotal < q.monthly * 1.15))) {
    if (q.monthly && q.monthlyTotal > q.monthly) q.monthlyHasTax = true;
    q.monthly = q.monthlyTotal;
  }
  delete q.monthlyTax;
  delete q.monthlyTotal;
  if (q.kind === "lease") {
    // On a lease, "down" is only one part of what's due at signing, so we don't treat it as the total.
    if (q.down !== undefined && q.dueAtSigning === undefined) q.downOnly = q.down;
    delete q.down;
  }
  return { quote: q, unread, found: Object.keys(q).filter((k) => !["kind", "addons", "monthlyHasTax", "downOnly"].includes(k)).length + q.addons.length };
}
