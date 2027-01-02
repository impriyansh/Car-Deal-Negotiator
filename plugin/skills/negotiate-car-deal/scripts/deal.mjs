import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
// src/math.js
const has$1 = (n) => typeof n === "number" && Number.isFinite(n);
const or0 = (n) => has$1(n) ? n : 0;
const sum = (list) => list.reduce((total, x) => total + or0(x.price), 0);
const toApr = (moneyFactor) => moneyFactor * 2400;
function missingForLease(q) {
	const need = {
		price: "selling price",
		msrp: "MSRP",
		months: "lease length",
		residualPct: "residual",
		monthly: "monthly payment"
	};
	return Object.keys(need).filter((k) => !has$1(q[k]) || q[k] <= 0).map((k) => need[k]);
}
const leaseTax = (q) => has$1(q.salesTax) ? 0 : or0(q.taxRate) / 100;
function monthlyWithTax(q) {
	if (!has$1(q.monthly)) return null;
	return q.monthlyHasTax ? q.monthly : q.monthly * (1 + leaseTax(q));
}
const leaseBill = (q) => q.price + or0(q.acqFee) + or0(q.docFee) + or0(q.govFees) + or0(q.salesTax) + sum(q.addons ?? []) - or0(q.rebates) - or0(q.tradeIn);
const residualOf = (q) => q.msrp * q.residualPct / 100;
const dueOf = (q) => has$1(q.dueAtSigning) ? q.dueAtSigning : monthlyWithTax(q) + or0(q.downOnly);
const leasedAmount = (q) => leaseBill(q) - (dueOf(q) - monthlyWithTax(q));
function hiddenMoneyFactor(q) {
	if (missingForLease(q).length) return null;
	const beforeTax = monthlyWithTax(q) / (1 + leaseTax(q));
	const amount = leasedAmount(q);
	const residual = residualOf(q);
	return (beforeTax - (amount - residual) / q.months) / (amount + residual);
}
function leasePayment(q, moneyFactor, due) {
	const t = leaseTax(q);
	const residual = residualOf(q);
	const perDollar = 1 / q.months + moneyFactor;
	return ((leaseBill(q) - due) * perDollar - residual * (1 / q.months - moneyFactor)) / (1 - (1 + t) * perDollar) * (1 + t);
}
function zeroDownPayment(q, moneyFactor) {
	const t = leaseTax(q);
	const residual = residualOf(q);
	const amount = leaseBill(q);
	return ((amount - residual) / q.months + (amount + residual) * moneyFactor) * (1 + t);
}
function readLease(q) {
	const missing = missingForLease(q);
	const withTax = monthlyWithTax(q);
	const due = withTax === null ? null : dueOf(q);
	const total = withTax !== null && q.months > 0 ? due + withTax * (q.months - 1) : null;
	const base = {
		kind: "lease",
		missing,
		withTax,
		due,
		total,
		taxUnknown: !has$1(q.salesTax) && q.taxRate !== 0 && (q.monthlyHasTax === void 0 || q.monthlyHasTax && !has$1(q.taxRate)),
		realMonthly: total === null ? null : total / q.months,
		discountPct: has$1(q.price) && q.msrp > 0 ? (1 - q.price / q.msrp) * 100 : null
	};
	if (missing.length) return base;
	const moneyFactor = hiddenMoneyFactor(q);
	return {
		...base,
		moneyFactor,
		apr: toApr(moneyFactor),
		zeroDown: zeroDownPayment(q, moneyFactor),
		residual: residualOf(q),
		addsUp: moneyFactor >= -2e-5 && toApr(moneyFactor) <= 15,
		expected: has$1(q.moneyFactor) ? leasePayment(q, q.moneyFactor, due) : null
	};
}
function buyTax(q) {
	if (has$1(q.salesTax)) return q.salesTax;
	return (or0(q.price) + or0(q.docFee) + sum(q.addons ?? [])) * or0(q.taxRate) / 100;
}
const outTheDoor = (q) => or0(q.price) + buyTax(q) + or0(q.acqFee) + or0(q.docFee) + or0(q.govFees) + sum(q.addons ?? []) - or0(q.rebates);
function loanPayment(amount, apr, months) {
	const r = apr / 1200;
	return Math.abs(r) < 1e-9 ? amount / months : amount * r / (1 - (1 + r) ** -months);
}
function hiddenApr(amount, monthly, months) {
	if (!(amount > 0 && monthly > 0 && months > 0)) return null;
	if (monthly * months < amount - 1) return null;
	let low = 0;
	let high = 100;
	if (loanPayment(amount, high, months) < monthly) return null;
	for (let i = 0; i < 60; i++) {
		const mid = (low + high) / 2;
		if (loanPayment(amount, mid, months) < monthly) low = mid;
		else high = mid;
	}
	return (low + high) / 2;
}
function readBuy(q) {
	const priced = has$1(q.price) && q.price > 0;
	const missing = priced || q.outTheDoor > 0 ? [] : ["selling price"];
	const base = {
		kind: "buy",
		missing,
		discountPct: has$1(q.price) && q.msrp > 0 ? (1 - q.price / q.msrp) * 100 : null
	};
	if (missing.length) return base;
	const worked = priced ? outTheDoor(q) : null;
	const start = has$1(q.outTheDoor) ? q.outTheDoor : worked;
	const borrowed = start - or0(q.tradeIn) - or0(q.down);
	const loan = has$1(q.monthly) && q.monthly > 0 && q.months > 0;
	const apr = loan ? hiddenApr(borrowed, q.monthly, q.months) : null;
	return {
		...base,
		worked,
		outTheDoor: start,
		borrowed,
		loan,
		apr,
		addsUp: !loan || apr !== null && apr <= 30,
		expected: loan && has$1(q.apr) ? loanPayment(borrowed, q.apr, q.months) : null,
		interest: loan ? Math.max(0, q.monthly * q.months - borrowed) : 0,
		total: loan ? start + Math.max(0, q.monthly * q.months - borrowed) : start
	};
}
const readDeal = (q) => q.kind === "buy" ? readBuy(q) : readLease(q);
function whatIf(q, changes) {
	const now = readDeal(q);
	const next = {
		...q,
		...changes
	};
	if (changes.removeAddons) next.addons = (q.addons ?? []).filter((_, i) => !changes.removeAddons.includes(i));
	delete next.removeAddons;
	if (q.kind === "buy") {
		if (now.missing.length) return null;
		const door = now.outTheDoor + (outTheDoor(next) - outTheDoor(q));
		const borrowed = door - or0(next.tradeIn) - or0(next.down);
		const apr = has$1(changes.apr) ? changes.apr : now.apr;
		const monthly = now.loan && apr !== null ? loanPayment(borrowed, apr, q.months) : null;
		return {
			outTheDoor: door,
			monthly,
			saved: monthly === null ? now.outTheDoor - door : (q.monthly - monthly) * q.months,
			savedMonthly: monthly === null ? 0 : q.monthly - monthly
		};
	}
	if (now.missing.length || !now.addsUp) return null;
	const monthly = leasePayment(next, has$1(changes.moneyFactor) ? changes.moneyFactor : now.moneyFactor, now.due);
	const saved = (now.withTax - monthly) * (q.months - 1);
	return {
		monthly,
		savedMonthly: now.withTax - monthly,
		saved
	};
}
// src/format.js
const money = (n) => (n < 0 ? "-" : "") + "$" + Math.abs(Math.round(n)).toLocaleString("en-US");
const percent = (n, digits = 1) => `${Number(n.toFixed(digits))}%`;
const has = (n) => typeof n === "number" && Number.isFinite(n);
// src/checks.js
const USEFUL_EXTRA = /warranty|service contract|gap|maintenance|wear|tire (and|&) wheel|key/i;
const PURE_MARKUP = /market adjustment|\badm\b|markup|addendum/i;
function checkQuote(q, { baseMoneyFactor, residualForMiles, bankApr } = {}) {
	const deal = readDeal(q);
	const out = [];
	const lease = q.kind === "lease";
	const add = (finding) => {
		const effect = finding.change ? whatIf(q, finding.change) : null;
		out.push({
			...finding,
			saved: effect ? effect.saved : 0,
			savedMonthly: effect ? effect.savedMonthly : 0
		});
	};
	const seen = {};
	(q.addons ?? []).forEach((a, i) => {
		if (!a.price) return;
		const name = a.name || "Extra";
		const id = `addon-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
		seen[id] = (seen[id] ?? 0) + 1;
		const markup = PURE_MARKUP.test(name);
		const useful = USEFUL_EXTRA.test(name);
		add({
			id: seen[id] > 1 ? `${id}-${seen[id]}` : id,
			level: useful ? "maybe" : "push",
			change: { removeAddons: [i] },
			removes: i,
			title: `${name}: ${money(a.price)}`,
			detail: markup ? "This is extra profit for the dealer, not something you get." : useful ? "This is optional. If you want it, get a price from your insurer or bank before you say yes." : "Add-ons like this are optional, even if it's already on the car.",
			ask: markup ? `take off the ${name} (${money(a.price)})` : `take off the ${name} (${money(a.price)}), I don't need it`
		});
	});
	if (has(q.msrp) && has(q.price) && q.price > q.msrp + 1) add({
		id: "over-msrp",
		level: "push",
		change: { price: q.msrp },
		title: `The price is ${money(q.price - q.msrp)} over MSRP`,
		detail: "MSRP is the maker's suggested price. Before paying more than that, see what other dealers will do.",
		ask: `bring the selling price down to MSRP (${money(q.msrp)})`
	});
	if (lease) checkLease();
	else checkBuy();
	const order = {
		push: 0,
		ask: 1,
		maybe: 2,
		know: 3
	};
	out.sort((a, b) => order[a.level] - order[b.level] || b.saved - a.saved);
	return {
		deal,
		findings: out
	};
	function checkLease() {
		if (deal.missing.length) add({
			id: "missing",
			level: "ask",
			title: `Missing: ${deal.missing.join(", ")}`,
			detail: "Without these, nobody can tell if the payment is fair.",
			ask: `send me the ${listOf(deal.missing)}`
		});
		if (!has(q.dueAtSigning) && has(q.monthly)) add({
			id: "no-due",
			level: "ask",
			title: "It doesn't say what's due at signing",
			detail: "A low payment can hide a big check on day one. Until you know, we assume only the first payment is due" + (q.downOnly ? " on top of the down payment." : "."),
			ask: "tell me the total due at signing, and what's in it"
		});
		const sure = !deal.missing.length && !deal.taxUnknown;
		if (!deal.missing.length && deal.taxUnknown) add(q.monthlyHasTax ? {
			id: "tax",
			level: "know",
			title: "Add your tax rate to check the interest",
			detail: "This payment has tax in it. Once we know the rate, we can take it out and see what's left."
		} : {
			id: "tax",
			level: "ask",
			title: "It doesn't say if the payment includes tax",
			detail: "If you know, pick one under the payment. Then we can check the interest too.",
			ask: "tell me if the payment includes tax"
		});
		if (!has(q.moneyFactor) && sure && deal.addsUp) add({
			id: "hidden-rate",
			level: "ask",
			title: `The interest rate isn't shown. It works out to about ${percent(deal.apr)}`,
			detail: "We worked it back from the payment. Leases call it the money factor, and some dealers raise it above what the lender charges.",
			ask: "tell me the money factor, and if that's the lender's base rate"
		});
		if (sure && !deal.addsUp) add({
			id: "no-sense",
			level: "ask",
			title: "These numbers don't fit together",
			detail: `To get this payment, the interest rate would have to be ${percent(deal.apr)}. A rebate, a fee or one of the numbers is probably missing or wrong.`,
			ask: "send me the full worksheet, because the payment doesn't match the other numbers"
		});
		const beforeTax = q.monthlyHasTax === false && deal.withTax > q.monthly + .5;
		const quoted = (v) => money(beforeTax ? v * q.monthly / deal.withTax : v);
		const expect = `${quoted(deal.expected ?? 0)}${beforeTax ? " before tax" : ""}`;
		const gap = sure && has(deal.expected) ? deal.withTax - deal.expected : 0;
		if (deal.addsUp && gap > Math.max(5, deal.expected * .01)) add({
			id: "payment-gap",
			level: "push",
			expect,
			change: { moneyFactor: q.moneyFactor },
			title: `The payment is ${quoted(gap)} a month higher than their own numbers give`,
			detail: `With the price, rate and residual they listed, it should be about ${expect}. Something isn't on the sheet.`,
			ask: `explain the payment, because your numbers come out to about ${quoted(deal.expected)} a month${beforeTax ? " before tax" : ""}`
		});
		else if (deal.addsUp && gap < -Math.max(5, (deal.expected ?? 0) * .01)) add({
			id: "payment-low",
			level: "ask",
			title: `The payment is ${quoted(-gap)} a month lower than their own numbers give`,
			detail: "There may be a rebate they didn't list. Ask, so it doesn't change when you sign.",
			ask: "list every rebate in this quote, so I can check I qualify"
		});
		const rate = q.moneyFactor ?? (sure ? deal.moneyFactor : void 0);
		if (has(baseMoneyFactor) && has(rate) && deal.addsUp && rate > baseMoneyFactor * 1.02) add({
			id: "rate",
			level: "push",
			change: sure ? { moneyFactor: baseMoneyFactor } : void 0,
			title: `The rate looks marked up: about ${percent(toApr(rate))} instead of ${percent(toApr(baseMoneyFactor))}`,
			detail: "You told us the lender's base rate. The difference is usually the dealer's to give back.",
			ask: `use the base money factor of ${trimMf(baseMoneyFactor)}`
		});
		if (has(residualForMiles) && has(q.residualPct) && Math.abs(residualForMiles - q.residualPct) >= .5) {
			const better = residualForMiles > q.residualPct;
			add({
				id: "residual",
				level: better ? "push" : "ask",
				change: better ? { residualPct: residualForMiles } : void 0,
				title: `The residual is ${percent(q.residualPct)}, but you expected ${percent(residualForMiles)}`,
				detail: "The residual depends on the miles you're allowed. This sheet may be priced for a different number of miles than you agreed.",
				ask: `confirm the miles per year in this quote, because I expected a ${percent(residualForMiles)} residual${q.miles ? ` for ${q.miles.toLocaleString("en-US")} miles` : ""}`
			});
		}
		if (!has(q.miles)) add({
			id: "no-miles",
			level: "ask",
			title: "It doesn't say how many miles you get",
			detail: "Going over the limit costs extra per mile when you return the car.",
			ask: "confirm how many miles a year this includes"
		});
		if (has(q.dueAtSigning) && has(deal.withTax)) {
			const extra = q.dueAtSigning - deal.withTax - (q.acqFee ?? 0) - (q.docFee ?? 0) - (q.govFees ?? 0) - (q.salesTax ?? 0);
			if (extra > 500) add({
				id: "money-down",
				level: "know",
				title: `About ${money(extra)} of what's due at signing is a down payment`,
				detail: `It makes the payment look smaller, but it isn't a discount. If the car is stolen or totaled, you may not get it back.${has(deal.zeroDown) && deal.addsUp ? ` With only the first payment due, this lease would be about ${money(deal.zeroDown)} a month.` : ""}`
			});
		}
		if (q.downOnly && !has(q.dueAtSigning)) add({
			id: "down-only",
			level: "know",
			title: `${money(q.downOnly)} down may not be the whole amount due`,
			detail: "Fees and the first payment are often added on top. Ask for the total."
		});
	}
	function checkBuy() {
		if (deal.missing.length) {
			add({
				id: "missing",
				level: "ask",
				title: "There's no selling price here",
				detail: "A monthly payment alone can hide almost anything.",
				ask: "send me the selling price and the full out-the-door price, itemized"
			});
			return;
		}
		if (deal.worked === null) add({
			id: "no-price",
			level: "ask",
			title: "The total isn't broken down",
			detail: "You have the full price, but not what's in it. Add-ons and fees are easy to miss that way.",
			ask: "send me the selling price, and every tax, fee and add-on in that total"
		});
		if (!has(q.outTheDoor)) add({
			id: "no-otd",
			level: "ask",
			title: "There's no out-the-door price",
			detail: `From what's listed, it comes to about ${money(deal.worked)}. Get their total in writing, with every tax and fee in it.`,
			ask: "send me the full out-the-door price in writing, with every tax and fee listed"
		});
		else if (deal.worked !== null && (has(q.salesTax) || has(q.taxRate)) && q.outTheDoor - deal.worked > Math.max(25, deal.worked * .002)) {
			const gap = q.outTheDoor - deal.worked;
			add({
				id: "otd-gap",
				level: "ask",
				title: `Their total is ${money(gap)} more than the lines add up to`,
				detail: "Something in the total isn't listed.",
				ask: `explain the extra ${money(gap)}, because the lines add up to ${money(deal.worked)}`
			});
		}
		if (!deal.loan) return;
		if (!deal.addsUp) {
			add({
				id: "no-sense",
				level: "ask",
				title: "The loan numbers don't fit together",
				detail: "The payment doesn't match the price and length of the loan. One of the numbers is probably missing or wrong.",
				ask: "send me the amount financed, the APR and the length of the loan"
			});
			return;
		}
		const gap = has(deal.expected) ? q.monthly - deal.expected : 0;
		if (gap > Math.max(3, (deal.expected ?? 0) * .01)) add({
			id: "payment-gap",
			level: "push",
			expect: money(deal.expected),
			change: { apr: q.apr },
			title: `The payment is ${money(gap)} a month higher than it should be`,
			detail: `At ${percent(q.apr, 2)} it should be about ${money(deal.expected)}. Extras are sometimes folded into the payment without being listed.`,
			ask: `explain the payment, because at ${percent(q.apr, 2)} it should be about ${money(deal.expected)}`
		});
		else if (!has(q.apr)) add({
			id: "hidden-rate",
			level: "ask",
			title: `The loan's rate isn't shown. It works out to about ${percent(deal.apr)}`,
			detail: "The dealer can add to the rate the lender gave them, and that part is open to haggling.",
			ask: "tell me the APR, and if that's the lowest rate the lender approved"
		});
		const rate = q.apr ?? deal.apr;
		if (has(bankApr) && rate > bankApr + .05) add({
			id: "rate",
			level: "push",
			change: { apr: bankApr },
			title: `Your bank offered ${percent(bankApr, 2)}, and this is ${percent(rate, 2)}`,
			detail: "Ask them to beat it. If they can't, use your bank's loan.",
			ask: `beat my bank's rate of ${percent(bankApr, 2)}`
		});
		if (q.months > 60) add({
			id: "long-loan",
			level: "know",
			title: `${q.months} months is a long loan`,
			detail: `The payment looks smaller, but you'd pay about ${money(deal.interest)} in interest, and you could owe more than the car is worth.`
		});
	}
}
function listOf(items) {
	if (items.length < 2) return items[0] ?? "";
	return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
const trimMf = (mf) => String(Number(mf.toFixed(5))).replace(/^0/, "");
function ifTheySayYes(q, findings) {
	const changes = {};
	const removed = [];
	for (const f of findings) if (f.change?.removeAddons) removed.push(...f.change.removeAddons);
	else Object.assign(changes, f.change);
	const rate = findings.find((f) => f.id === "rate");
	if (rate) Object.assign(changes, rate.change);
	if (removed.length) changes.removeAddons = removed;
	return whatIf(q, changes);
}
const LINES = {
	msrp: "MSRP",
	price: "Selling price",
	monthly: "Monthly payment",
	dueAtSigning: "Due at signing",
	outTheDoor: "Out-the-door price",
	months: "Months",
	miles: "Miles a year",
	moneyFactor: "Money factor",
	apr: "APR",
	residualPct: "Residual",
	rebates: "Rebates",
	acqFee: "Acquisition fee",
	docFee: "Doc fee",
	govFees: "Title and registration",
	taxRate: "Tax rate",
	salesTax: "Sales tax",
	down: "Down payment",
	downOnly: "Down payment",
	tradeIn: "Trade-in"
};
const DIFFERENT = (key, lease) => key === "msrp" || key === "months" && lease;
const MORE_IS_GOOD = /* @__PURE__ */ new Set([
	"miles",
	"residualPct",
	"rebates",
	"tradeIn"
]);
const NEW_COST = /* @__PURE__ */ new Set([
	"acqFee",
	"docFee",
	"govFees",
	"salesTax",
	"down",
	"downOnly",
	"addon"
]);
const PROMISE = /* @__PURE__ */ new Set([
	"price",
	"apr",
	"monthly",
	"dueAtSigning",
	"outTheDoor",
	"months",
	"miles",
	"rebates",
	"tradeIn"
]);
const taxWords = (q) => q.monthlyHasTax === true || has(q.salesTax) ? "included" : q.monthlyHasTax === false ? "extra" : "not said";
function comparePaperwork(agreed, paper) {
	const rows = [];
	const lease = agreed.kind === "lease";
	if (agreed.kind !== paper.kind) rows.push({
		key: "kind",
		label: "Kind of deal",
		agreed: lease ? "lease" : "purchase",
		paper: lease ? "purchase" : "lease",
		state: "unclear"
	});
	if (agreed.kind === "lease" && has(agreed.monthly) && has(paper.monthly)) {
		const [a, b] = [taxWords(agreed), taxWords(paper)];
		if (a !== b) rows.push({
			key: "tax",
			label: "Tax in the payment",
			agreed: a,
			paper: b,
			state: b === "extra" ? "worse" : a === "extra" ? "better" : "unclear"
		});
		const rate = agreed.taxRate ?? paper.taxRate;
		if (a !== b && has(rate) && ![a, b].includes("not said")) {
			const full = (q) => Math.round(monthlyWithTax({
				...q,
				taxRate: q.taxRate ?? rate
			}) * 100) / 100;
			agreed = {
				...agreed,
				monthly: full(agreed)
			};
			paper = {
				...paper,
				monthly: full(paper)
			};
		}
	}
	for (const [key, label] of Object.entries(LINES)) {
		const [a, b] = [agreed[key], paper[key]];
		if (!has(a) && !has(b)) continue;
		if (!has(a) || !has(b)) {
			rows.push({
				key,
				label,
				agreed: a ?? null,
				paper: b ?? null,
				state: has(a) ? "gone" : "new",
				...has(a) && key === "moneyFactor" ? { note: "Often left out. Ask for it" } : {}
			});
			continue;
		}
		const same = Math.abs(a - b) < (key === "moneyFactor" ? 5e-6 : .5) && !(["apr", "taxRate"].includes(key) && Math.abs(a - b) >= .01);
		rows.push({
			key,
			label,
			agreed: a,
			paper: b,
			state: same ? "same" : DIFFERENT(key, lease) ? "unclear" : b > a === MORE_IS_GOOD.has(key) ? "better" : "worse"
		});
	}
	const norm = (s) => (s || "Extra").toLowerCase().replace(/[^a-z0-9]/g, "");
	const left = [...agreed.addons ?? []];
	for (const extra of paper.addons ?? []) {
		const i = left.findIndex((x) => norm(x.name) === norm(extra.name));
		const was = i >= 0 ? left.splice(i, 1)[0] : null;
		const state = !was ? "new" : Math.abs(was.price - extra.price) < .5 ? "same" : extra.price > was.price ? "worse" : "better";
		rows.push({
			key: "addon",
			label: extra.name || "Extra",
			agreed: was?.price ?? null,
			paper: extra.price,
			state
		});
	}
	for (const x of left) rows.push({
		key: "addon",
		label: x.name || "Extra",
		agreed: x.price,
		paper: null,
		state: "gone"
	});
	return rows.map((r) => ({
		...r,
		ask: r.state === "worse" || r.state === "unclear" || r.state === "new" && NEW_COST.has(r.key) || r.state === "gone" && PROMISE.has(r.key)
	}));
}
// src/reader.js
const num = (s) => Number(String(s).replace(/[$,\s]/g, ""));
const round6 = (n) => Math.round(n * 1e6) / 1e6;
function newPart(text) {
	const all = String(text ?? "");
	const cut = all.search(/^[ \t>]*(?:On\b[^\n]{5,120}(?:\n[^\n]{0,120})?\bwrote:|-{2,} ?Original Message ?-{2,}|_{10,}\s*\n\s*From:|From:[^\n]+\n\s*(?:Sent|Date|To):)/im);
	return (cut > 0 ? all.slice(0, cut) : all).split("\n").filter((line) => !/^\s*>/.test(line)).join("\n").trim() || all.trim();
}
const MONEY = String.raw`\$?\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)`;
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
	["dueAtSigning", /(?<!\bbalance )\bdue\b(?! (?:on|by|before|date|the|each|every))/]
];
const EXTRAS = /\b(nitrogen|etch(?:ing)?|tint|paint protection|protection (?:package|pkg|plan)|sealant|ceramic|fabric|scotch ?gard|clear bra|ppf|lojack|gps|tracker|tracking|anti[- ]?theft|theft|alarm|key (?:replacement|protection)|wheel locks?|all[- ]weather mats?|floor mats?|mud ?guards?|door edge|pinstripes?|gap(?: insurance| coverage| waiver)?|(?:extended |service )?warranty|service contract|maintenance(?: plan)?|wear(?: and tear| & tear)?(?: coverage| protection)?|tire (?:and|&) wheel|dealer prep|prep fee|reconditioning|recon|market adjustment|adm|additional dealer markup|addendum|appearance (?:package|pkg)|accessor(?:y|ies)|brake[- ]?(?:wrap|light|pulse)|pulse|vip package|desert package|window film)\b/;
const TOO_MUCH = 1e4;
const MARKUP = /market adjustment|\badm\b|markup|addendum/;
function amountsIn(text) {
	const all = [...text.matchAll(new RegExp(String.raw`([-(]\s*)?(?<![\d.,%])${MONEY}(?!\s?%|\d|[a-z])`, "gi"))].filter((m) => {
		const [before, after] = [text.slice(0, m.index), text.slice(m.index + m[0].length)];
		if (/^[-\s]?(?:miles?|mi|years?|yrs?|months?|mos?)\b/i.test(after)) return false;
		if (m[0].includes("$")) return true;
		if (num(m[2]) < 20 || /^(?:\s*(?:hours?|hrs?|days?|weeks?|minutes?|of (?:each|every|the)|\+|(?:or (?:higher|better|above) )?credit|fico)|[/:]\d)/i.test(after)) return false;
		if (/(?:\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*|\b(?:score|fico)(?: (?:of|is|over|above))?\s*:?\s*)$/i.test(before)) return false;
		return !/^(?:19|20)\d\d$/.test(m[2]) || /^\s*(?:total |cash )?(?:due|down|das|drive|rebate|off\b|discount)/i.test(after) || /\b(?:due(?: at (?:lease )?signing)?|signing|down(?: payment)?|drive[- ]?off|rebates?|das|fee)\s*[:=-]?\s*(?:is |of )?\$?$/i.test(before);
	});
	const clear = all.filter((m) => /[$,]/.test(m[0]));
	return clear.length ? clear : all;
}
function labelsIn(text) {
	let left = text.toLowerCase();
	const labels = [];
	for (const [key, regex] of LABELS) {
		const m = left.match(regex);
		if (!m) continue;
		labels.push({
			key,
			name: m[0],
			at: m.index,
			end: m.index + m[0].length
		});
		left = left.slice(0, m.index) + "_".repeat(m[0].length) + left.slice(m.index + m[0].length);
	}
	return labels.sort((a, b) => a.at - b.at);
}
const title = (s) => s.trim().replace(/^[-•*\d.)\s]+/, "").replace(/\s+/g, " ").replace(/^./, (c) => c.toUpperCase());
function readQuote(text) {
	const q = { addons: [] };
	const unread = [];
	let t = ` ${String(text ?? "")} `.replace(/[\u2013\u2014\u2212]/g, "-").replace(/\u00a0/g, " ").replace(/[’‘]/g, "'").replace(/ {4,}/g, "   ");
	t = t.replace(/\$\s?(\d{1,3}(?:\.\d{1,2})?)\s?k\b/gi, (_, k) => `$${Math.round(Number(k) * 1e3)}`).replace(/(?<![\d.,/])(\d{1,3}(?:\.\d)?)\s?k(?=[ ]+(?:total )?(?:due|down|das|drive|otd|out the door|msrp))/gi, (_, k) => `$${Math.round(Number(k) * 1e3)}`).replace(/([a-z).])[ ]*(?:\||\t| {3,})[\s|]*(?=[-(]?\s?\$?\s?\d)/gi, "$1: ");
	const take = (regex, save) => {
		t = t.replace(regex, (...m) => save(...m) === false ? m[0] : " ; ");
	};
	const once = (key, value) => {
		if (q[key] !== void 0 || !Number.isFinite(value)) return false;
		q[key] = value;
	};
	take(/https?:\/\/\S+|\S+@\S+\.\w+/gi, () => {});
	take(/(?:\+?1[-. ])?\(?\b\d{3}\)?[-. ]\d{3}[-. ]\d{4}\b/g, () => {});
	take(/\b(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-Z])[A-HJ-NPR-Z0-9]{17}\b/g, () => {});
	take(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g, () => {});
	take(/(?:\b(?:money factor|mf|rate|factor)\b\s*(?:is|of|=|:|@|at)?\s*)?(?<![\d,$])0?\.(00\d{1,5})\b/gi, (_, d) => once("moneyFactor", Number(`0.${d}`)));
	take(/\b(?:residual(?: value)?|rv)\b\s*(?:is|of|=|:|@|at)?\s*(\d{2}(?:\.\d{1,2})?)\s?%/gi, (_, d) => once("residualPct", Number(d)));
	take(/(\d{2}(?:\.\d{1,2})?)\s?%\s*(?:residual|rv)\b/gi, (_, d) => once("residualPct", Number(d)));
	take(new RegExp(String.raw`\bresidual(?: value)?\b\s*(?:is|of|=|:|@|at)?\s*${MONEY}`, "gi"), (_, d) => {
		if (num(d) < 1e3) return false;
		q.residualDollars = num(d);
	});
	take(/(\d{1,2}(?:\.\d{1,4})?)\s?%\s*(?:sales )?tax\b/gi, (_, d) => once("taxRate", Number(d)));
	take(/\b(?:sales )?tax(?: rate)?\b\s*(?:is|of|=|:|@|at|\()?\s*(\d{1,2}(?:\.\d{1,4})?)\s?%\)?/gi, (_, d) => once("taxRate", Number(d)));
	const best = (key, regex, rate) => {
		let top = null;
		for (const m of t.matchAll(regex)) {
			const [before, after] = [t.slice(0, m.index).split("\n").pop(), t.slice(m.index + m[0].length).split("\n")[0]];
			const line = before + m[0] + after;
			let points = rate(before, after, m[0]);
			if (/\$\s?[\d,.]+\s*(?:\/|per|a)\s*mo|monthly payment|\bpayment (?:of|is)\b/i.test(line)) points += 2;
			if (/\b(?:specials?|advertised|as low as|ask (?:me |us )?about|qualified|available|promo\w*)\b/i.test(line)) points -= 2;
			if (!top || points > top.points) top = {
				points,
				value: Number(m.slice(1).find((x) => x !== void 0))
			};
		}
		if (top && top.points > -4) once(key, top.value);
		take(regex, () => {});
	};
	best("apr", /(\d{1,2}(?:\.\d{1,3})?)\s?%\s*(?:apr|interest|financing)\b|\b(?:apr|interest(?: rate)?|rate)\b\s*(?:is|of|=|:|@|at)?\s*(\d{1,2}(?:\.\d{1,3})?)\s?%|(?<=\b\d{2}\s?(?:months?|mos?)\.?\s*(?:@|at)\s*)(\d{1,2}(?:\.\d{1,3})?)\s?%|(\d{1,2}(?:\.\d{1,3})?)\s?%(?=\s*(?:for|over|x|\/)\s*\d{2}\s*(?:months?|mos?)\b)/gi, (before, after, all) => /financing/i.test(all) ? -1 : 0);
	take(/\b(24|27|30|33|36|39|42|48)\s*(?:mo(?:nths?|s)?\.?)?\s*\/\s*(7\.5|7,500|7500|10|12|15|10,000|12,000|15,000|10000|12000|15000)\s*k?\b(?:\s*(?:miles?|mi)\b)?(?:\s*(?:per|\/|a)\s*(?:year|yr))?/gi, (_, m, k) => {
		once("months", Number(m));
		const miles = num(k);
		once("miles", miles < 100 ? miles * 1e3 : miles);
	});
	take(/\b(\d{1,2},?\d{3})\s*(?:miles?|mi)\b\.?\s*(?:(?:per|\/|a)\s*(?:year|yr)|annual(?:ly)?|yearly)/gi, (_, k) => once("miles", num(k)));
	take(/\b(?:annual (?:miles|mileage)|(?:miles|mileage)(?: allowance)?(?:\s*(?:per|\/|a)\s*(?:year|yr))?)\s*[:=]?\s*(\d{1,2},?\d{3}|\d{1,2}(?:\.5)?\s?k)\b/gi, (_, k) => {
		const miles = /k$/i.test(k) ? parseFloat(k) * 1e3 : num(k);
		return miles >= 5e3 && miles <= 3e4 && miles % 500 === 0 ? once("miles", miles) : false;
	});
	take(/(?<![\d/])(?<!year ?\/ ?)(?<!yr ?\/ ?)\b(\d{1,2}(?:\.\d)?)\s?k\b(?! (?:for|on|toward))\s*(?:(?:miles?|mi)\b)?\.?(?:\s*(?:per|\/|a)\s*(?:year|yr))?(?![- ]*(?:bumper|powertrain|warranty|service|factory|limited|basic|oil))/gi, (whole, k) => /y/i.test(whole) || [
		7.5,
		10,
		12,
		15,
		18,
		20
	].includes(Number(k)) ? once("miles", Number(k) * 1e3) : false);
	best("months", /\b(?:number of (?:monthly )?(?:payments|months)|months|(?:monthly |lease )payments)\b\s*[:=]\s*(\d{2})\b(?!,?\d)|\b(?:lease term|term|length)\b\s*[:=]?\s*(\d{2})\b|\b(\d{2})\s*[- ]?\s*(?:months?|mos?|mths?)\b\.?/gi, (before, after, all) => {
		return (/^[^.,;$]{0,30}\b(?:maintenance|warranty|roadside|service|siriusxm|satellite|subscription|coverage)\b/i.test(after) || /\b(?:maintenance|warranty|roadside|service plan|subscription|coverage)\b[^.;$]{0,15}$/i.test(before) ? -5 : 0) + (/^\s*(?:lease|term|loan)\b/i.test(after) || /[a-z]\s*[:=]?\s*\d+$/i.test(all) ? 2 : 0) + (/financing for\s*$/i.test(before) ? -1 : 0);
	});
	const hasTax = (after) => {
		if (/^[\s.,(]*tax(?:es)?\s*(?:is |are )?(?:incl|in\b)/i.test(after)) return true;
		if (/^[\s.,(]*tax(?:es)?\s*(?:is |are )?(?:extra|not incl|additional|on top)/i.test(after)) return false;
		if (/^[\s.,(]*(?:\+|plus|before|excluding|excl\.?|not including|w\/o|without)\s*(?:sales )?tax/i.test(after)) return false;
		if (/^[\s.,(]*(?:incl(?:uding|udes|\.)?|with|w\/|after)\s*(?:sales |all )?tax/i.test(after)) return true;
	};
	const taxNote = (after) => {
		q.monthlyHasTax = hasTax(after) ?? q.monthlyHasTax;
		if (q.monthlyHasTax === void 0) delete q.monthlyHasTax;
	};
	let sure = false;
	const save = (key, amount, name = "") => {
		if (key === "skip") return;
		if (key === "rebates" || key === "govFees") q[key] = (q[key] ?? 0) + amount;
		else if (key === "price" && !sure && /sell|sale|agreed/.test(name)) {
			sure = true;
			q.price = amount;
		} else return once(key, amount);
	};
	const notThis = (key, between) => ["price", "msrp"].includes(key) && /\binclud|\bincl\b/i.test(between) || key === "tradeIn" && /\b(?:up to|could|might|may)\b/i.test(between);
	const notCharged = (line, m) => /\b(?:removed?|removing|waived?|waiving|no charge|free|took off|taken off|taking off|complimentary)\b/i.test(line) || /^-[$\d]/.test(m[0]) && /(?:^|[\s:])$/.test(line.slice(0, m.index));
	take(new RegExp(String.raw`\$\s?${MONEY.slice(6)}\s*(?:off|below|under)\s*(?:of )?(?:the )?(?:msrp|sticker|list)(?: price)?`, "gi"), (_, d) => {
		once("discount", num(d));
	});
	const REBATE = String.raw`(?:rebates?|incentives?|cash back|lease cash|bonus cash|customer cash|loyalty|conquest)`;
	t = t.replace(new RegExp(String.raw`(\$\s?[\d,.]+\s*\(?)(?:after|includes?|including|incl\.?|reflects|net of)\s+(?:all |the |a )?\$\s?[\d,.]+[^.\n;,)$]{0,30}?\b${REBATE}\b`, "gi"), "$1");
	const rebateIsIn = new RegExp(String.raw`\b(?:after|with|includes?|including|net of) (?:all )?${REBATE}[^:\n]{0,15}:\s*\$?\d`, "i").test(t);
	const addExtra = (name, fallback, price) => {
		if (price > 0) q.addons.push({
			name: name && name.length <= 40 ? name : title(fallback),
			price
		});
	};
	const isExtra = (extra, amount) => extra && (amount < TOO_MUCH || MARKUP.test(extra[0]));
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
		if (!colon && /^\s*(?:\/|per\b|a month|due|down|otd|out\b|total|drive|das|off|rebate|discount|msrp|doc|in\b)/i.test(after)) return line;
		const labels = labelsIn(name);
		const label = labels[0]?.key.startsWith("monthly") ? labels.find((l) => l.key === "skip") ?? labels[0] : labels[0];
		const extra = name.toLowerCase().match(EXTRAS);
		const amount = num(m[2]);
		if (isExtra(extra, amount) && (!label || extra.index <= label.at || !colon)) {
			if (!notCharged(line, m)) addExtra(title(name.replace(/[:=\-(]+\s*$/, "")), extra[0], amount);
			return ` ; ${after}`;
		}
		if (!label || !colon && label.at > 15) return line;
		if (!colon && notThis(label.key, name.slice(label.end))) return ` ; ${after}`;
		const saved = save(label.key, amount, label.name) !== false;
		if (label.key.startsWith("monthly")) {
			const rest = name.slice(label.end);
			const note = rest.search(/(?:\+|plus|before|excl|not incl|w\/|without|incl|with|after|tax)/i);
			const tax = hasTax(after) ?? (note >= 0 ? hasTax(rest.slice(note)) : void 0);
			if (saved && tax !== void 0) q.monthlyHasTax = tax;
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
	take(new RegExp(String.raw`(?<![\d,.])\$\s?(\d{3,4}(?:\.\d{1,2})?|\d,\d{3})(?=\s*(?:\+|plus|with|w\/|incl|before)[a-z]*\s*(?:sales )?tax\b(?! ?,? ?(?:title|ttl)))`, "gi"), (...m) => {
		const [at, whole] = [m[m.length - 2], m[m.length - 1]];
		if (/^\s*(?:\+|plus)\s*(?:sales )?tax[^,.;\n]{0,10}\b(?:due|down|drive|at signing)\b/i.test(whole.slice(at + m[0].length))) return once("dueAtSigning", num(m[1]));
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
	const pieces = t.split(/\n|;|\||\t| {3,}|,(?!\d{3}\b)|\.(?=\s)|\band\b(?=[^\n]{0,40}\d)|\bwith\b/i);
	for (const piece of pieces) {
		const found = amountsIn(piece);
		if (!found.length) continue;
		const labels = labelsIn(piece);
		const extra = piece.toLowerCase().match(EXTRAS);
		const amount = num(found[found.length - 1][2]);
		const taken = extra && labels.some((l) => l.end <= found[0].index) && extra.index > found[0].index;
		if (isExtra(extra, amount) && !taken) {
			if (notCharged(piece, found[found.length - 1])) continue;
			addExtra(title(piece.slice(0, found[0].index).replace(/[:=\-(]+\s*\$?\s*$/, "")), extra[0], amount);
			continue;
		}
		if (!labels.length) {
			const name = title(piece.slice(0, found[0].index).replace(/[:=\-(]+\s*\$?\s*$/, "")) || title(piece.slice(found[0].index + found[0][0].length).replace(/[).!?]+\s*$/, ""));
			if (found[0][0].includes("$") && name.length > 2 && name.length < 40) unread.push({
				name,
				price: num(found[0][2])
			});
			continue;
		}
		const numberFirst = found[0].index < labels[0].at;
		const used = /* @__PURE__ */ new Set();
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
	if (q.price === void 0 && q.discount !== void 0 && q.msrp) q.price = q.msrp - q.discount;
	delete q.discount;
	if (q.residualPct === void 0 && q.residualDollars && q.msrp) q.residualPct = round6(q.residualDollars / q.msrp * 100);
	delete q.residualDollars;
	if (rebateIsIn) delete q.rebates;
	if (q.tradeOwed !== void 0) q.tradeIn = (q.tradeIn ?? 0) - q.tradeOwed;
	delete q.tradeOwed;
	const leaseWords = /\b(lease(?! specials?\b)|leasing|residual|money factor|mf|acquisition|due at signing|cap cost|drive[- ]?off)\b/i.test(text);
	const leased = q.moneyFactor !== void 0 || q.residualPct !== void 0 || /\b(?:\d{2}[- ]?(?:months?|mo)\.? lease|lease (?:term|payment|quote))\b/i.test(text);
	const bought = q.apr !== void 0 || q.outTheDoor !== void 0;
	q.kind = leased || !bought && (leaseWords || q.miles && q.months || q.dueAtSigning !== void 0 && q.monthly) ? "lease" : "buy";
	if (q.kind === "buy" && q.outTheDoor === void 0 && q.total > (q.price ?? 0)) q.outTheDoor = q.total;
	delete q.total;
	const tax = q.monthlyTax ?? (q.kind === "lease" && q.monthly && q.salesTax < Math.min(200, q.monthly * .15) ? q.salesTax : void 0);
	if (q.monthly && tax) {
		if (tax === q.salesTax) delete q.salesTax;
		if (!q.monthlyHasTax) {
			q.taxRate ??= Math.round(tax / q.monthly * 1e5) / 1e3;
			q.monthlyHasTax = false;
		}
	}
	if (q.monthlyTotal && (!q.monthly || q.monthlyTotal >= q.monthly && q.monthlyTotal < q.monthly * 1.15)) {
		if (q.monthly && q.monthlyTotal > q.monthly) q.monthlyHasTax = true;
		q.monthly = q.monthlyTotal;
	}
	delete q.monthlyTax;
	delete q.monthlyTotal;
	if (q.kind === "lease") {
		if (q.down !== void 0 && q.dueAtSigning === void 0) q.downOnly = q.down;
		delete q.down;
	}
	return {
		quote: q,
		unread,
		found: Object.keys(q).filter((k) => ![
			"kind",
			"addons",
			"monthlyHasTax",
			"downOnly"
		].includes(k)).length + q.addons.length
	};
}
// src/rounds.js
const SMALLEST_STEP = {
	lease: 3,
	buy: 50
};
function scoreOffer(quote, want = {}) {
	const deal = readDeal(quote);
	const why = [];
	const kind = want.kind ?? quote.kind;
	if (quote.kind !== kind) return {
		score: null,
		why: [kind === "lease" ? "it's a purchase, not a lease" : "it's a lease, not a purchase"]
	};
	const noTax = (quote.taxRate ?? want.taxRate) === 0;
	if (quote.kind === "lease") {
		if (!has(quote.monthly) || quote.monthly <= 0) why.push("no monthly payment");
		if (!has(quote.months) || quote.months <= 0) why.push("no lease length");
		if (!has(quote.dueAtSigning)) why.push("no total due at signing");
		if (!has(quote.miles)) why.push("no miles per year");
		if (want.months && quote.months && quote.months !== want.months) why.push(`it's for ${quote.months} months, not ${want.months}`);
		if (want.miles && quote.miles && quote.miles < want.miles) why.push(`it's only ${quote.miles.toLocaleString("en-US")} miles a year`);
		if (noTax) {} else if (quote.monthlyHasTax === void 0 && !has(quote.salesTax)) why.push("it doesn't say if the payment includes tax");
		else if (quote.monthlyHasTax === false && !has(quote.taxRate) && !has(quote.salesTax) && !has(want.taxRate)) why.push("no tax rate");
	} else if (!has(quote.outTheDoor)) why.push("no out-the-door price");
	if (why.length) return {
		score: null,
		why
	};
	const withTax = quote.kind === "lease" && !has(quote.taxRate) && has(want.taxRate) ? {
		...quote,
		taxRate: want.taxRate
	} : quote;
	const d = withTax === quote ? deal : readDeal(withTax);
	return {
		score: quote.kind === "lease" ? d.realMonthly : quote.outTheDoor,
		why
	};
}
const last = (list) => list[list.length - 1];
function readBoard(board, now = Date.now()) {
	const want = board.want ?? {};
	const step = SMALLEST_STEP[want.kind ?? "lease"];
	const rows = (board.dealers ?? []).map((d) => {
		const offers = (d.offers ?? []).map((o) => ({
			...o,
			...scoreOffer(o.quote, want)
		}));
		const newest = last(offers.filter((o) => o.score !== null));
		return {
			dealer: d,
			offers,
			best: newest && !newest.gone ? newest : null,
			latest: last(offers) ?? null,
			lastAsk: last(d.asks ?? []) ?? null
		};
	});
	const leader = rows.filter((r) => !r.dealer.out && r.best).reduce((a, b) => a === null || b.best.score < a.best.score || b.best.score === a.best.score && b.best.at < a.best.at ? b : a, null);
	for (const r of rows) {
		const ask = r.lastAsk;
		const heardBack = ask && Math.max(last(r.offers)?.at ?? 0, r.dealer.repliedAt ?? 0) > ask.at;
		const late = ask?.replyBy && now > ask.replyBy;
		const asks = r.dealer.asks ?? [];
		const beat = last(asks.filter((a) => has(a.beat)))?.beat;
		const newLow = leader && leader !== r && (!has(beat) || Math.abs(leader.best.score - beat) >= step);
		const quoted = last(r.offers.filter((o) => o.score !== null))?.at ?? 0;
		const chased = asks.filter((a) => ["missing", "again"].includes(a.kind) && a.at > quoted).length >= 2;
		if (r.dealer.out) r.state = "out";
		else if (r === leader) r.state = "leading";
		else if (!ask && !r.latest) r.state = "new";
		else if (r.latest && r.latest.score === null && !r.latest.gone && (!ask || heardBack) && !chased) r.state = "incomplete";
		else if (ask && !heardBack && !late && !(newLow && ask.kind === "first")) r.state = "waiting";
		else if (newLow) r.state = "ask";
		else if (ask && !heardBack) r.state = "silent";
		else if (!leader && !r.best && !chased) r.state = "again";
		else r.state = r.best || leader ? "held" : "empty";
	}
	const todo = rows.filter((r) => [
		"new",
		"incomplete",
		"again",
		"ask"
	].includes(r.state));
	const waiting = rows.filter((r) => r.state === "waiting");
	return {
		rows,
		leader,
		todo,
		waiting,
		rounds: Math.max(0, ...rows.map((r) => (r.dealer.asks ?? []).filter((a) => has(a.beat)).length)),
		done: Boolean(leader) && rows.length > 1 && !todo.length && !waiting.length,
		alone: Boolean(leader) && rows.length === 1
	};
}
const update = (board, id, fn) => ({
	...board,
	dealers: board.dealers.map((d) => d.id === id ? {
		...d,
		...fn(d)
	} : d)
});
const addOffer = (board, id, quote, { at = Date.now(), text = "", written = true } = {}) => reopen(board, update(board, id, (d) => ({
	out: false,
	outReason: void 0,
	cantBeat: false,
	offers: [...d.offers ?? [], {
		quote,
		at,
		text,
		written
	}]
})), id);
const markAsked = (board, id, { kind, beat = null, at = Date.now(), replyBy = null, text = "" }) => update(board, id, (d) => ({ asks: [...d.asks ?? [], {
	kind,
	beat,
	at,
	replyBy,
	text
}] }));
const CANT_BEAT = "can't beat it";
const markOut = (board, id, reason = CANT_BEAT, cantBeat = reason === CANT_BEAT) => reopen(board, update(board, id, () => ({
	out: true,
	outReason: reason,
	cantBeat
})), id);
const markIn = (board, id) => update(board, id, () => ({
	out: false,
	outReason: void 0,
	cantBeat: false
}));
function reopen(before, after, except) {
	const [was, now] = [readBoard(before).leader, readBoard(after).leader];
	if (!was || now && now.best.score <= was.best.score + .5) return after;
	return {
		...after,
		dealers: after.dealers.map((d) => d.id !== except && d.out && (d.cantBeat || d.outReason === CANT_BEAT) ? {
			...d,
			out: false,
			outReason: void 0,
			cantBeat: false
		} : d)
	};
}
function markGone(board, id) {
	const best = readBoard({
		...board,
		dealers: board.dealers.filter((d) => d.id === id).map((d) => ({
			...d,
			out: false
		}))
	}).rows[0]?.best;
	if (!best) return board;
	return reopen(board, update(board, id, (d) => ({ offers: d.offers.map((o) => o.at === best.at ? {
		...o,
		gone: true
	} : o) })), id);
}
const markReplied = (board, id, at = Date.now(), text = "", out = false) => update(board, id, (d) => ({
	repliedAt: at,
	...text ? { talks: [...d.talks ?? [], {
		at,
		text,
		...out ? { out } : {}
	}] } : {}
}));
// src/messages.js
function carName(want = {}) {
	return [
		want.year,
		want.make,
		want.model,
		want.trim
	].filter(Boolean).join(" ").trim() || "the car";
}
function aCar(want = {}, unknown = "a new car") {
	const name = carName(want);
	return name === "the car" ? unknown : `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name}`;
}
const terms = (want) => {
	if (want.kind === "buy") return "";
	const parts = [want.months && `${want.months} months`, want.miles && `${want.miles.toLocaleString("en-US")} miles a year`].filter(Boolean);
	return parts.length ? ` for ${parts.join(" and ")}` : "";
};
const sign = (want) => want.name ? `\n\nThanks,\n${want.name}` : "\n\nThanks!";
const deadline = (replyBy) => replyBy ? ` by ${new Date(replyBy).toLocaleString("en-US", {
	weekday: "long",
	month: "long",
	day: "numeric",
	hour: "numeric",
	minute: "2-digit"
}).replace(":00", "")}` : "";
function firstMessage(want, { dealer = "", replyBy, listed = null } = {}) {
	const lease = want.kind !== "buy";
	const extras = [want.packages && `with ${want.packages}`, want.color && `in ${want.color}`].filter(Boolean).join(", ");
	const asks = lease ? [
		"MSRP and selling price",
		"Money factor and residual",
		"Every rebate, and who qualifies",
		"Every fee and any dealer add-ons",
		"Monthly payment with tax, and the total due at signing"
	] : [
		"Selling price",
		"Every rebate, and who qualifies",
		"Every fee and any dealer add-ons",
		"The full out-the-door price, with tax"
	];
	return `Hi${dealer ? ` ${dealer} team` : ""},

I'm looking to ${lease ? "lease" : "buy"} ${aCar(want)}${extras ? ` ${extras}` : ""}${terms(want)}. I'm asking a few dealers and will go with the best written offer.${listed ? `

I saw this advertised: ${[listed.title, listed.detail].filter(Boolean).join(", ")}${listed.url ? ` (${listed.url})` : ""}. Can you match it or do better?` : ""}

For a car you have or can get, could you reply${deadline(replyBy)} with these?
${asks.map((a, i) => `${i + 1}. ${a}`).join("\n")}

Please include the VIN. Email is best for me.${sign(want)}`;
}
function offerLine(quote, score) {
	if (quote.kind === "buy") return `${money(quote.outTheDoor)} out the door`;
	const tax = quote.monthlyHasTax ? "including tax" : has(quote.salesTax) ? "with the tax already in the deal" : "plus tax";
	return `${money(quote.monthly)} a month ${tax}, ${money(quote.dueAtSigning)} due at signing, ${quote.months} months, ${quote.miles.toLocaleString("en-US")} miles a year${has(score) ? ` (${money(score)} a month all in)` : ""}`;
}
function beatMessage(want, best, { dealer = "", own = null, replyBy } = {}) {
	const lease = best.quote.kind !== "buy";
	const proof = best.written === false ? "" : " I have it in writing and can share the numbers.";
	return `Hi${dealer ? ` ${dealer} team` : ""},

${own ? "Thanks for your offer. " : ""}Another dealer has offered me this on ${aCar(want, "the car I want")}:

${offerLine(best.quote, best.score)}
${proof ? `\n${proof.trim()}\n` : ""}
Can you beat it${deadline(replyBy)}? If so, please send your full quote with ${lease ? "the payment, the total due at signing and every fee" : "the out-the-door price and every fee"}. If you can't, no problem, just let me know.${sign(want)}`;
}
function againMessage(want, { dealer = "" } = {}) {
	return `Hi${dealer ? ` ${dealer} team` : ""},

Thanks for getting back to me. I'm comparing written quotes before I visit anyone. Could you email me ${want.kind === "buy" ? "the selling price, every fee and the full out-the-door price" : "the selling price, every fee, the monthly payment with tax and the total due at signing"}${terms(want)}?${sign(want)}`;
}
function missingMessage(want, why, { dealer = "" } = {}) {
	const need = why.map((w) => w.replace(/^no /, "the ").replace(/^it doesn't say if the payment includes tax$/, "whether the payment includes tax"));
	const nouns = need.filter((w) => /^(the|whether)/.test(w));
	const wrong = need.filter((w) => !/^(the|whether)/.test(w));
	const lines = [];
	if (nouns.length) lines.push(`Could you also send me ${listOf(nouns)}?`);
	if (wrong.length) lines.push(`I also noticed ${listOf(wrong)}. Could you redo the quote${terms(want)}?`);
	return `Hi${dealer ? ` ${dealer} team` : ""},

Thanks for the quote. ${lines.join(" ")} I want to compare every offer the same way.${sign(want)}`;
}
function acceptMessage(want, best, { dealer = "" } = {}) {
	return `Hi${dealer ? ` ${dealer} team` : ""},

Your offer is the best one I have, and I'd like to go ahead:

${offerLine(best.quote)}

Before I come in, please send me the final paperwork with every line on it, and confirm nothing will be added. If it matches, I'm ready to sign.${sign(want)}`;
}
// src/tactics.js
const TACTICS = [
	{
		id: "come-in",
		heard: "Come in and we'll talk numbers",
		look: /\b(come (?:on )?(?:in|by)(?=\s*(?:and|to|for|today|tonight|tomorrow|this|so|when|[.?!,]|$))|come (?:on )?down (?:to (?:the|our)|and|today|tomorrow)|stop by|visit us|appointment|when can you (?:come|stop|make|get|visit|be)|in person|test drive)/i,
		means: "They know it's harder to compare prices, or leave, once you're sitting there.",
		say: "I'm happy to come in once we agree on the numbers. Can you email me the full quote first?",
		source: ["FTC", "https://consumer.ftc.gov/articles/financing-or-leasing-car"]
	},
	{
		id: "call",
		heard: "Can you hop on a quick call?",
		look: /\b(give (?:me|us) a call|call me|quick call|hop on|(?:best|good|cell) (?:phone )?number (?:to|for)|(?:what(?:'s| is)|send me|share) (?:your|a good|the best) (?:phone |cell |mobile )?number|your phone number|good time to (?:call|talk|chat))\b/i,
		means: "A number said on the phone is easy to change later. A written one isn't.",
		say: "I'd rather keep it in writing so I don't mix up quotes. Email or text works great.",
		source: ["FTC", "https://consumer.ftc.gov/articles/financing-or-leasing-car"]
	},
	{
		id: "payment",
		heard: "What monthly payment do you want?",
		look: /\b(what (?:monthly )?payment|payment (?:are you|were you|range|in mind)|monthly budget|where do you need to be)\b/i,
		means: "If you name a payment, they can hit it by stretching the loan or asking for more up front.",
		say: "I'd like to settle the price first. What's your best selling price, with every fee listed?",
		source: ["Edmunds", "https://www.edmunds.com/car-buying/negotiating-101.html"]
	},
	{
		id: "today",
		heard: "This price is only good today",
		look: /\b(today only|only good (?:for )?today|good (?:through|until) (?:today|tonight)|by end of day|expires? (?:today|tonight)|won'?t last)\b/i,
		means: "It may be true at the end of a month. It's also a way to stop you from asking around.",
		say: "Thanks for letting me know. If it's the best offer once I've heard from everyone, I'll move fast. Can you put it in writing?",
		source: ["Edmunds", "https://www.edmunds.com/car-buying/when-you-shouldnt-sleep-on-a-car-deal.html"]
	},
	{
		id: "final",
		heard: "That's the best we can do",
		look: /\b(best (?:we|i) can do|best price|lowest (?:we|i) can|final (?:offer|price)|no(?:t any)? (?:more )?(?:room|wiggle)|can'?t go (?:any )?lower|bottom line)\b/i,
		means: "The price may really be done. Asking for the same cut twice rarely helps, so ask for something else.",
		say: "I hear you on the price. Is there anything else you could do, like the base interest rate, removing the add-ons, or including the first service?",
		source: ["Edmunds", "https://www.edmunds.com/car-buying/negotiating-101.html"]
	},
	{
		id: "proof",
		heard: "Send me the other dealer's quote",
		look: /\b((?:send|show|see|forward)[^.?!]{0,20}\b(?:their|other|another|competing|competitor'?s?|that)\b[^.?!]{0,15}(?:quote|offer|worksheet|deal)|(?:quote|offer) (?:you have|you got) from|proof of|in writing from)\b/i,
		means: "It's a fair question. They want to know the other offer is real before they fight for it.",
		say: "Sure, I can share the numbers. Here's the offer I have:",
		source: ["Edmunds", "https://www.edmunds.com/car-buying/negotiating-101.html"]
	},
	{
		id: "already-on",
		heard: "The add-ons are already on the car",
		look: /\b(already (?:on|installed|added)|pre-?installed|every (?:car|vehicle) (?:comes|has)|can'?t (?:remove|take (?:it|them|that) off)|mandatory|required package)\b/i,
		means: "You don't have to pay for extras you don't want, whatever they say is required. Ask them to drop the charge.",
		say: "That's fine, you can leave it on. I just won't pay extra for it. Can you take the charge off, or find me one without it?",
		source: ["FTC", "https://consumer.ftc.gov/consumer-alerts/2024/08/car-dealerships-cant-charge-you-add-ons-you-dont-want"]
	},
	{
		id: "credit",
		heard: "Fill in a credit application first",
		look: /\b(credit (?:app|application|check|score)|run your credit|social security|ssn|pre-?qual)/i,
		means: "They don't need this to give you a price. It can come after you've picked a dealer.",
		say: "I'll do the credit application once we've agreed on the numbers. For now, please quote it with top-tier credit.",
		source: ["Jalopnik", "https://jalopnik.com/1733417642"]
	},
	{
		id: "trade",
		heard: "Do you have a trade-in?",
		look: /\b(trade[- ]?in|trading (?:in|anything)|have a trade)\b/i,
		means: "Mixing your old car into the deal makes both prices harder to see.",
		say: "Let's settle the price of this car first. We can talk about my old one after that.",
		source: ["FTC", "https://consumer.ftc.gov/articles/financing-or-leasing-car"]
	},
	{
		id: "sold",
		heard: "That one's sold, but I have another",
		look: /\b(just sold|been sold|no longer available|sold (?:that|it)|(?:similar|another|different) (?:one|car|model|vehicle|trim))\b/i,
		means: "Sometimes it's true. Sometimes the first car was only there to get you to write in.",
		say: "Thanks. Please send the VIN and window sticker for the one you have, with the full price, so I can compare it properly.",
		source: ["AARP", "https://www.aarp.org/auto/car-buying/insider-secrets-from-top-car-salesman/"]
	}
];
function spotTactics(text) {
	return TACTICS.filter((t) => t.look.test(text ?? "")).slice(0, 2);
}
// src/dealers.js
const MAKES = [
	"Acura",
	"Alfa Romeo",
	"Audi",
	"BMW",
	"Buick",
	"Cadillac",
	"Chevrolet",
	"Chrysler",
	"Dodge",
	"Fiat",
	"Ford",
	"Genesis",
	"GMC",
	"Honda",
	"Hyundai",
	"Infiniti",
	"Jaguar",
	"Jeep",
	"Kia",
	"Land Rover",
	"Lexus",
	"Lincoln",
	"Maserati",
	"Mazda",
	"Mercedes-Benz",
	"Mini",
	"Mitsubishi",
	"Nissan",
	"Porsche",
	"Ram",
	"Subaru",
	"Toyota",
	"Volkswagen",
	"Volvo"
];
const ALSO = {
	chevy: "chevrolet",
	vw: "volkswagen",
	mercedes: "mercedes-benz",
	benz: "mercedes-benz",
	"range-rover": "land-rover",
	landrover: "land-rover",
	alfa: "alfa-romeo",
	"mini-cooper": "mini"
};
const NO_DEALERS = [
	"tesla",
	"rivian",
	"lucid",
	"polestar",
	"scout"
];
const slug = (s) => String(s ?? "").toLowerCase().trim().replace(/[^a-z]+/g, "-").replace(/^-|-$/g, "");
function makeFile(make) {
	const s = slug(make);
	const name = ALSO[s] ?? s;
	return MAKES.some((m) => slug(m) === name) ? name : null;
}
function milesBetween([lat1, lon1], [lat2, lon2]) {
	const r = Math.PI / 180;
	const a = Math.sin((lat2 - lat1) * r / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin((lon2 - lon1) * r / 2) ** 2;
	return 7918 * Math.asin(Math.sqrt(a));
}
const phone = (p) => /^\d{10}$/.test(p) ? `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}` : "";
async function load$1(name) {
	const r = await fetch(`./dealers/${name}.json`);
	if (!r.ok) throw new Error(r.status);
	return r.json();
}
async function listDate(read = load$1) {
	const { release } = await read("updated");
	return (/* @__PURE__ */ new Date(`${release.slice(0, 10)}T12:00:00Z`)).toLocaleDateString("en-US", {
		year: "numeric",
		month: "long",
		day: "numeric",
		timeZone: "UTC"
	});
}
async function findNearby({ make, zip, radius = 50 }, read = load$1) {
	if (!make) throw new Error("Fill in the make first, such as Toyota.");
	if (NO_DEALERS.includes(slug(make))) throw new Error(`${make} sells straight to you at a set price, so there are no dealers to compare.`);
	const file = makeFile(make);
	if (!file) throw new Error(`"${make}" isn't on our list. Check the spelling, or add dealers yourself below.`);
	if (!/^\d{5}$/.test(zip ?? "")) throw new Error("Fill in your 5-digit ZIP code first.");
	const files = await Promise.all([read(`zip-${zip[0]}`), read(file)]).catch(() => {
		throw new Error("The dealer list didn't load. Check your connection and try again.");
	});
	const here = files[0][zip];
	if (!here) throw new Error(`We don't know where ${zip} is. Try a ZIP code next to it.`);
	return files[1].map(([name, street, city, state, code, lat, lon, tel, website, email]) => ({
		name,
		city,
		address: `${street}, ${city}, ${state} ${code}`.trim(),
		phone: phone(tel),
		website: website || null,
		email: email || "",
		miles: milesBetween(here, [lat, lon])
	})).filter((d) => d.miles <= (radius || 50)).sort((a, b) => a.miles - b.miles);
}
// src/cli.js
const HELP = `Commands. Input is JSON on stdin unless it says otherwise.
  read                  stdin is a dealer's message as plain text. Pulls out the numbers
  check                 { quote, baseMoneyFactor?, residualForMiles?, bankApr? }. What's padded, and what each fix saves
  whatif                { quote, findingIds: [] }. The new payment or price if they say yes
  paperwork             { agreed, paper }. Compares two quotes line by line
  near                  { make, zip, radius }. Dealers in the saved list, nearest first. Needs the internet
  start   board.json    { want: { kind, year, make, model, trim, packages, color, zip, radius, months, miles, taxRate, name } }
  dealers board.json    [{ name, city?, email?, website?, contactPage? }]. Adds dealers and skips ones it has
  status  board.json    no input. Who's winning, and the message each dealer should get next
  sent    board.json    { dealer, kind, beat, text, replyBy? }. Save a message only after it really went out.
                        With no replyBy, they get two days before silence counts as a no
  offer   board.json    { dealer, quote, text?, written? }
  reply   board.json    { dealer }. They answered, but made no offer
  out     board.json    { dealer, reason? }. They can't beat it
  back    board.json    { dealer }. They're in again
  gone    board.json    { dealer }. Their best offer is no longer good`;
const fail = (text) => {
	console.error(text);
	process.exit(1);
};
const print = (x) => console.log(JSON.stringify(x, null, 2));
const dollars = (n) => typeof n === "number" ? Math.round(n * 100) / 100 : n;
const [command, file] = process.argv.slice(2);
if (!command || command === "help" || command === "--help") {
	console.log(HELP);
	process.exit(0);
}
const stdin = () => readFileSync(0, "utf8");
const input = () => {
	try {
		return JSON.parse(stdin());
	} catch {
		return fail("The input isn't valid JSON.");
	}
};
const quoteOf = (q) => q && ["lease", "buy"].includes(q.kind) ? {
	addons: [],
	...q
} : fail("A quote needs \"kind\": \"lease\" or \"buy\".");
function load() {
	if (!file) fail("Say which board file to use.");
	if (!existsSync(file)) fail(`There's no board at ${file}. Make one with "start".`);
	try {
		return JSON.parse(readFileSync(file, "utf8"));
	} catch {
		return fail(`${file} isn't a board I can read.`);
	}
}
function save(board) {
	writeFileSync(`${file}.new`, JSON.stringify(board, null, 2));
	renameSync(`${file}.new`, file);
	print(status(board));
}
const find = (board, name) => board.dealers.find((d) => d.name.toLowerCase() === String(name ?? "").trim().toLowerCase()) ?? fail(`"${name}" isn't on the board. It has: ${board.dealers.map((d) => d.name).join(", ") || "nobody yet"}.`);
const clock = (board) => Math.max(Date.now(), ...board.dealers.flatMap((d) => [
	d.repliedAt ?? 0,
	...d.offers.map((o) => o.at),
	...d.asks.map((a) => a.at)
]).map((t) => t + 1));
function status(board) {
	const now = readBoard(board);
	const { want } = board;
	const messageFor = (r) => {
		const dealer = r.dealer.name;
		if (r.state === "incomplete") return {
			kind: "missing",
			beat: null,
			text: missingMessage(want, r.latest.why, { dealer })
		};
		if (r.state === "again") return {
			kind: "again",
			beat: null,
			text: againMessage(want, { dealer })
		};
		if (now.leader && now.leader !== r) return {
			kind: "beat",
			beat: now.leader.best.score,
			text: beatMessage(want, now.leader.best, {
				dealer,
				own: r.latest?.quote
			})
		};
		return {
			kind: "first",
			beat: null,
			text: firstMessage(want, { dealer })
		};
	};
	return {
		done: now.done,
		summary: now.done ? "Nobody can beat the best offer." : now.todo.length ? `${now.todo.length} to write to.` : now.waiting.length ? `Waiting for ${now.waiting.length}.` : "Add dealers or offers.",
		round: now.rounds,
		best: now.leader && {
			dealer: now.leader.dealer.name,
			allIn: dollars(now.leader.best.score),
			offer: offerLine(now.leader.best.quote),
			written: now.leader.best.written !== false,
			accept: now.done ? acceptMessage(want, now.leader.best, { dealer: now.leader.dealer.name }) : void 0
		},
		dealers: now.rows.map((r) => ({
			name: r.dealer.name,
			state: r.state,
			allIn: dollars(r.best?.score ?? null),
			offers: r.offers.length,
			cantCompare: r.latest?.score === null ? r.latest.why : void 0,
			replyBy: r.state === "waiting" && r.lastAsk.replyBy ? new Date(r.lastAsk.replyBy).toISOString() : void 0,
			email: r.dealer.email,
			contactPage: r.dealer.contactPage ?? r.dealer.website
		})),
		next: now.todo.map((r) => ({
			dealer: r.dealer.name,
			...messageFor(r)
		}))
	};
}
const LIST = process.env.CAR_DEAL_LIST ?? "https://impriyansh.github.io/Car-Deal-Negotiator/dealers";
async function fromList(name) {
	const url = `${LIST}/${name}.json`;
	try {
		const r = await fetch(url, { signal: AbortSignal.timeout(1e4) });
		if (r.ok) return await r.json();
	} catch {}
	return JSON.parse(execFileSync("curl", [
		"-fsS",
		"--max-time",
		"15",
		url
	], {
		encoding: "utf8",
		maxBuffer: 2e7,
		stdio: [
			"ignore",
			"pipe",
			"ignore"
		]
	}));
}
const commands = {
	async near() {
		const { make, zip, radius } = input();
		try {
			const [dealers, listed] = await Promise.all([findNearby({
				make,
				zip: String(zip ?? ""),
				radius: Number(radius) || 50
			}, fromList), listDate(fromList).catch(() => null)]);
			print({
				listFrom: listed,
				dealers: dealers.map((d) => ({
					...d,
					miles: Math.round(d.miles)
				}))
			});
		} catch (e) {
			fail(e.message);
		}
	},
	read() {
		const text = newPart(stdin());
		const { quote, unread, found } = readQuote(text);
		print({
			found,
			quote,
			notSureAbout: unread,
			whatTheyreSaying: spotTactics(text).map(({ heard, means, say }) => ({
				heard,
				means,
				say
			}))
		});
	},
	check() {
		const { quote, ...known } = input();
		const q = quoteOf(quote);
		const { deal, findings } = checkQuote(q, known);
		print({
			allIn: dollars(scoreOffer(q).score),
			worked: deal,
			findings: findings.map(({ change, removes, ...f }) => ({
				...f,
				saved: dollars(f.saved),
				savedMonthly: dollars(f.savedMonthly)
			}))
		});
	},
	whatif() {
		const { quote, findingIds = [], ...known } = input();
		const q = quoteOf(quote);
		print(ifTheySayYes(q, checkQuote(q, known).findings.filter((f) => findingIds.includes(f.id))) ?? { problem: "There aren't enough numbers to work this out." });
	},
	paperwork() {
		const { agreed, paper } = input();
		print(comparePaperwork(quoteOf(agreed), quoteOf(paper)));
	},
	start() {
		if (!file) fail("Say which board file to make.");
		if (existsSync(file)) fail(`${file} is already there. Use it, or pick another name.`);
		const { want } = input();
		for (const k of [
			"months",
			"miles",
			"taxRate",
			"radius"
		]) {
			if (want?.[k] === void 0 || want[k] === null || want[k] === "") {
				if (want) delete want[k];
				continue;
			}
			want[k] = Number(String(want[k]).replace(/[,%]/g, ""));
			if (!Number.isFinite(want[k])) fail(`"${k}" must be a number.`);
		}
		if (!["lease", "buy"].includes(want?.kind)) fail("\"want\" needs \"kind\": \"lease\" or \"buy\".");
		save({
			want,
			dealers: []
		});
	},
	dealers() {
		const board = load();
		const list = [input()].flat();
		const have = new Set(board.dealers.map((d) => d.name.toLowerCase()));
		for (const d of list) {
			const name = String(d?.name ?? "").trim();
			if (!name) fail("Every dealer needs a name.");
			if (have.has(name.toLowerCase())) continue;
			have.add(name.toLowerCase());
			board.dealers.push({
				...d,
				name,
				id: name.toLowerCase(),
				offers: [],
				asks: []
			});
		}
		save(board);
	},
	status() {
		print(status(load()));
	},
	sent() {
		const board = load();
		const { dealer, kind, beat = null, text = "", replyBy } = input();
		if (![
			"first",
			"beat",
			"missing",
			"again",
			"push"
		].includes(kind)) fail("\"kind\" must be first, beat, missing, again or push.");
		if (kind === "beat" && typeof beat !== "number") fail("A \"beat\" message needs the number you asked them to beat.");
		const by = replyBy ? Date.parse(replyBy) : Date.now() + 1728e5;
		if (Number.isNaN(by)) fail("\"replyBy\" must be a date and time, such as 2027-01-15T17:00:00-08:00.");
		save(markAsked(board, find(board, dealer).id, {
			kind,
			beat,
			text,
			replyBy: by,
			at: clock(board)
		}));
	},
	offer() {
		const board = load();
		const { dealer, quote, text = "", written = true } = input();
		save(addOffer(board, find(board, dealer).id, quoteOf(quote), {
			text,
			written,
			at: clock(board)
		}));
	},
	reply() {
		const board = load();
		save(markReplied(board, find(board, input().dealer).id, clock(board)));
	},
	out() {
		const board = load();
		const { dealer, reason } = input();
		const { id } = find(board, dealer);
		save(markOut(markReplied(board, id, clock(board)), id, reason, true));
	},
	back() {
		const board = load();
		save(markIn(board, find(board, input().dealer).id));
	},
	gone() {
		const board = load();
		const next = markGone(board, find(board, input().dealer).id);
		if (next === board) fail("They have no offer to take off.");
		save(next);
	}
};
if (!Object.hasOwn(commands, command)) fail(`I don't know "${command}".\n${HELP}`);
await commands[command]();
export {};
