// The bidding rounds. Every dealer is asked to beat the best real offer so far,
// again and again, until nobody does.
//
// A "board" looks like this:
//   { want: {...}, dealers: [{ id, name, out, offers: [...], asks: [...] }] }
// An offer is a quote plus the time it arrived. An ask is a message we sent,
// with the number we asked them to beat (or null for the first message).
import { readDeal } from "./math.js";
import { has } from "./format.js";

// A new offer has to be better by at least this much to start another round.
// Without it, dealers could trade one-dollar cuts forever.
export const SMALLEST_STEP = { lease: 3, buy: 50 };

// Turn an offer into one all-in number, so different deals can be compared.
// Lease: everything you pay, spread over the months. Purchase: out-the-door price.
export function scoreOffer(quote, want = {}) {
  const deal = readDeal(quote);
  const why = [];
  const kind = want.kind ?? quote.kind;
  if (quote.kind !== kind) return { score: null, why: [kind === "lease" ? "it's a purchase, not a lease" : "it's a lease, not a purchase"] };
  const noTax = (quote.taxRate ?? want.taxRate) === 0; // some states don't tax car sales
  if (quote.kind === "lease") {
    if (!has(quote.monthly) || quote.monthly <= 0) why.push("no monthly payment");
    if (!has(quote.months) || quote.months <= 0) why.push("no lease length");
    if (!has(quote.dueAtSigning)) why.push("no total due at signing");
    if (!has(quote.miles)) why.push("no miles per year");
    if (want.months && quote.months && quote.months !== want.months) why.push(`it's for ${quote.months} months, not ${want.months}`);
    if (want.miles && quote.miles && quote.miles < want.miles) why.push(`it's only ${quote.miles.toLocaleString("en-US")} miles a year`);
    if (noTax) { /* nothing to ask about tax */ }
    else if (quote.monthlyHasTax === undefined && !has(quote.salesTax)) why.push("it doesn't say if the payment includes tax");
    else if (quote.monthlyHasTax === false && !has(quote.taxRate) && !has(quote.salesTax) && !has(want.taxRate)) why.push("no tax rate");
  } else if (!has(quote.outTheDoor)) why.push("no out-the-door price");
  if (why.length) return { score: null, why };
  const withTax = quote.kind === "lease" && !has(quote.taxRate) && has(want.taxRate) ? { ...quote, taxRate: want.taxRate } : quote;
  const d = withTax === quote ? deal : readDeal(withTax);
  return { score: quote.kind === "lease" ? d.realMonthly : quote.outTheDoor, why };
}

const last = (list) => list[list.length - 1];

// Work out where everyone stands right now.
export function readBoard(board, now = Date.now()) {
  const want = board.want ?? {};
  const step = SMALLEST_STEP[want.kind ?? "lease"];
  const rows = (board.dealers ?? []).map((d) => {
    const offers = (d.offers ?? []).map((o) => ({ ...o, ...scoreOffer(o.quote, want) }));
    // A dealer's newest full quote is the one that stands, even if it costs more than the one before.
    const newest = last(offers.filter((o) => o.score !== null));
    const best = newest && !newest.gone ? newest : null;
    return { dealer: d, offers, best, latest: last(offers) ?? null, lastAsk: last(d.asks ?? []) ?? null };
  });
  const inPlay = rows.filter((r) => !r.dealer.out && r.best);
  // If two offers are equal, the one that came first wins.
  const leader = inPlay.reduce((a, b) => (a === null || b.best.score < a.best.score || (b.best.score === a.best.score && b.best.at < a.best.at) ? b : a), null);

  for (const r of rows) {
    const ask = r.lastAsk;
    const heardBack = ask && Math.max(last(r.offers)?.at ?? 0, r.dealer.repliedAt ?? 0) > ask.at;
    const late = ask?.replyBy && now > ask.replyBy;
    // Is the best offer now clearly lower than the last number we asked them to beat? Or is that
    // number gone, so the one to beat is higher and they may have a chance again?
    const asks = r.dealer.asks ?? [];
    const beat = last(asks.filter((a) => has(a.beat)))?.beat;
    const newLow = leader && leader !== r && (!has(beat) || Math.abs(leader.best.score - beat) >= step);
    // Ask twice for what's missing, and then leave them be.
    const quoted = last(r.offers.filter((o) => o.score !== null))?.at ?? 0;
    const chased = asks.filter((a) => ["missing", "again"].includes(a.kind) && a.at > quoted).length >= 2;

    if (r.dealer.out) r.state = "out";
    else if (r === leader) r.state = "leading";
    else if (!ask && !r.latest) r.state = "new";
    // They answered, but the quote is missing something, so we can't rank it yet.
    else if (r.latest && r.latest.score === null && !r.latest.gone && (!ask || heardBack) && !chased) r.state = "incomplete";
    // Give them time to answer before writing again. The one exception: a dealer who was only asked
    // for a quote can be told the number to beat as soon as there is one.
    else if (ask && !heardBack && !late && !(newLow && ask.kind === "first")) r.state = "waiting";
    else if (newLow) r.state = "ask";
    else if (ask && !heardBack) r.state = "silent";
    // They wrote back, but nobody has given a full quote yet, so ask for the numbers again.
    else if (!leader && !r.best && !chased) r.state = "again";
    else r.state = r.best || leader ? "held" : "empty";
  }

  const todo = rows.filter((r) => ["new", "incomplete", "again", "ask"].includes(r.state));
  const waiting = rows.filter((r) => r.state === "waiting");
  const rounds = Math.max(0, ...rows.map((r) => (r.dealer.asks ?? []).filter((a) => has(a.beat)).length));
  return {
    rows, leader, todo, waiting, rounds,
    // We're done when there's a best offer, nobody is left to ask, and nobody still has time to answer.
    done: Boolean(leader) && rows.length > 1 && !todo.length && !waiting.length,
    alone: Boolean(leader) && rows.length === 1,
  };
}

// These return a new board instead of changing the old one.
const update = (board, id, fn) => ({ ...board, dealers: board.dealers.map((d) => (d.id === id ? { ...d, ...fn(d) } : d)) });

export const addOffer = (board, id, quote, { at = Date.now(), text = "", written = true } = {}) =>
  reopen(board, update(board, id, (d) => ({ out: false, outReason: undefined, cantBeat: false, offers: [...(d.offers ?? []), { quote, at, text, written }] })), id);

export const markAsked = (board, id, { kind, beat = null, at = Date.now(), replyBy = null, text = "" }) =>
  update(board, id, (d) => ({ asks: [...(d.asks ?? []), { kind, beat, at, replyBy, text }] }));

// The dealer said they can't beat it, or the person is done with them.
// Their earlier offer stays on the list but can no longer win.
const CANT_BEAT = "can't beat it";
export const markOut = (board, id, reason = CANT_BEAT, cantBeat = reason === CANT_BEAT) =>
  reopen(board, update(board, id, () => ({ out: true, outReason: reason, cantBeat })), id);
export const markIn = (board, id) => update(board, id, () => ({ out: false, outReason: undefined, cantBeat: false }));
export const removeDealer = (board, id) => reopen(board, { ...board, dealers: board.dealers.filter((d) => d.id !== id) });

// When the best offer goes away or gets worse, dealers who only dropped out because they
// couldn't beat it are back in. Their own offer may be the best one now.
function reopen(before, after, except) {
  const [was, now] = [readBoard(before).leader, readBoard(after).leader];
  if (!was || (now && now.best.score <= was.best.score + 0.5)) return after;
  return { ...after, dealers: after.dealers.map((d) => (d.id !== except && d.out && (d.cantBeat || d.outReason === CANT_BEAT) ? { ...d, out: false, outReason: undefined, cantBeat: false } : d)) };
}

// A dealer's offer ran out.
export function markGone(board, id) {
  const best = readBoard({ ...board, dealers: board.dealers.filter((d) => d.id === id).map((d) => ({ ...d, out: false })) }).rows[0]?.best;
  if (!best) return board;
  return reopen(board, update(board, id, (d) => ({ offers: d.offers.map((o) => (o.at === best.at ? { ...o, gone: true } : o)) })), id);
}

// The dealer answered without a new offer, such as "that's our best price".
export const markReplied = (board, id, at = Date.now(), text = "", out = false) =>
  update(board, id, (d) => ({ repliedAt: at, ...(text ? { talks: [...(d.talks ?? []), { at, text, ...(out ? { out } : {}) }] } : {}) }));
