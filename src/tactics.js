// What dealers say, what it usually means, and a calm way to answer.
// The wording is our own. Each tip points to where the advice comes from.
export const TACTICS = [
  {
    id: "come-in", heard: "Come in and we'll talk numbers", look: /\b(come (?:on )?(?:in|by)(?=\s*(?:and|to|for|today|tonight|tomorrow|this|so|when|[.?!,]|$))|come (?:on )?down (?:to (?:the|our)|and|today|tomorrow)|stop by|visit us|appointment|when can you (?:come|stop|make|get|visit|be)|in person|test drive)/i,
    means: "They know it's harder to compare prices, or leave, once you're sitting there.",
    say: "I'm happy to come in once we agree on the numbers. Can you email me the full quote first?",
    source: ["FTC", "https://consumer.ftc.gov/articles/financing-or-leasing-car"],
  },
  {
    id: "call", heard: "Can you hop on a quick call?", look: /\b(give (?:me|us) a call|call me|quick call|hop on|(?:best|good|cell) (?:phone )?number (?:to|for)|(?:what(?:'s| is)|send me|share) (?:your|a good|the best) (?:phone |cell |mobile )?number|your phone number|good time to (?:call|talk|chat))\b/i,
    means: "A number said on the phone is easy to change later. A written one isn't.",
    say: "I'd rather keep it in writing so I don't mix up quotes. Email or text works great.",
    source: ["FTC", "https://consumer.ftc.gov/articles/financing-or-leasing-car"],
  },
  {
    id: "payment", heard: "What monthly payment do you want?", look: /\b(what (?:monthly )?payment|payment (?:are you|were you|range|in mind)|monthly budget|where do you need to be)\b/i,
    means: "If you name a payment, they can hit it by stretching the loan or asking for more up front.",
    say: "I'd like to settle the price first. What's your best selling price, with every fee listed?",
    source: ["Edmunds", "https://www.edmunds.com/car-buying/negotiating-101.html"],
  },
  {
    id: "today", heard: "This price is only good today", look: /\b(today only|only good (?:for )?today|good (?:through|until) (?:today|tonight)|by end of day|expires? (?:today|tonight)|won'?t last)\b/i,
    means: "It may be true at the end of a month. It's also a way to stop you from asking around.",
    say: "Thanks for letting me know. If it's the best offer once I've heard from everyone, I'll move fast. Can you put it in writing?",
    source: ["Edmunds", "https://www.edmunds.com/car-buying/when-you-shouldnt-sleep-on-a-car-deal.html"],
  },
  {
    id: "final", heard: "That's the best we can do", look: /\b(best (?:we|i) can do|best price|lowest (?:we|i) can|final (?:offer|price)|no(?:t any)? (?:more )?(?:room|wiggle)|can'?t go (?:any )?lower|bottom line)\b/i,
    means: "The price may really be done. Asking for the same cut twice rarely helps, so ask for something else.",
    say: "I hear you on the price. Is there anything else you could do, like the base interest rate, removing the add-ons, or including the first service?",
    source: ["Edmunds", "https://www.edmunds.com/car-buying/negotiating-101.html"],
  },
  {
    id: "proof", heard: "Send me the other dealer's quote", look: /\b((?:send|show|see|forward)[^.?!]{0,20}\b(?:their|other|another|competing|competitor'?s?|that)\b[^.?!]{0,15}(?:quote|offer|worksheet|deal)|(?:quote|offer) (?:you have|you got) from|proof of|in writing from)\b/i,
    means: "It's a fair question. They want to know the other offer is real before they fight for it.",
    say: "Sure, I can share the numbers. Here's the offer I have:",
    source: ["Edmunds", "https://www.edmunds.com/car-buying/negotiating-101.html"],
  },
  {
    id: "already-on", heard: "The add-ons are already on the car", look: /\b(already (?:on|installed|added)|pre-?installed|every (?:car|vehicle) (?:comes|has)|can'?t (?:remove|take (?:it|them|that) off)|mandatory|required package)\b/i,
    means: "You don't have to pay for extras you don't want, whatever they say is required. Ask them to drop the charge.",
    say: "That's fine, you can leave it on. I just won't pay extra for it. Can you take the charge off, or find me one without it?",
    source: ["FTC", "https://consumer.ftc.gov/consumer-alerts/2024/08/car-dealerships-cant-charge-you-add-ons-you-dont-want"],
  },
  {
    id: "credit", heard: "Fill in a credit application first", look: /\b(credit (?:app|application|check|score)|run your credit|social security|ssn|pre-?qual)/i,
    means: "They don't need this to give you a price. It can come after you've picked a dealer.",
    say: "I'll do the credit application once we've agreed on the numbers. For now, please quote it with top-tier credit.",
    source: ["Jalopnik", "https://jalopnik.com/1733417642"],
  },
  {
    id: "trade", heard: "Do you have a trade-in?", look: /\b(trade[- ]?in|trading (?:in|anything)|have a trade)\b/i,
    means: "Mixing your old car into the deal makes both prices harder to see.",
    say: "Let's settle the price of this car first. We can talk about my old one after that.",
    source: ["FTC", "https://consumer.ftc.gov/articles/financing-or-leasing-car"],
  },
  {
    id: "sold", heard: "That one's sold, but I have another", look: /\b(just sold|been sold|no longer available|sold (?:that|it)|(?:similar|another|different) (?:one|car|model|vehicle|trim))\b/i,
    means: "Sometimes it's true. Sometimes the first car was only there to get you to write in.",
    say: "Thanks. Please send the VIN and window sticker for the one you have, with the full price, so I can compare it properly.",
    source: ["AARP", "https://www.aarp.org/auto/car-buying/insider-secrets-from-top-car-salesman/"],
  },
];

// Which of these does a dealer's message sound like? Two at most, so it stays useful.
export function spotTactics(text) {
  return TACTICS.filter((t) => t.look.test(text ?? "")).slice(0, 2);
}
