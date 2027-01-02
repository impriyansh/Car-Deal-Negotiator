# Car Deal Negotiator

**[Try it live](https://impriyansh.github.io/Car-Deal-Negotiator/)**

Buying or leasing a car usually means comparing quotes that don't line up. One dealer has a low payment and a big check on day one. Another hides an add-on in the middle. This turns every quote into one honest number, shows you what to push on, and keeps asking dealers to beat the best real offer until nobody can.

![A sample quote being checked](docs/check.png)

## What it does

**Check a quote.** Paste a dealer's email. You get the real monthly cost or the out-the-door price, the extras you can take off, the interest rate hidden in the payment, and a reply that's ready to send.

**Make dealers compete.** Type in the car and your ZIP code, and it lists the dealers near you with their address, phone, website and, when there is one, a sales email. Pick the ones you want, send each the message it writes, and paste in what they say. The board ranks every offer, writes the "can you beat this?" message for each dealer, and tells you when the bidding is over. Press "Watch an example" to see a made-up bidding war.

**Before you sign.** Compare the final paperwork with the deal you agreed to, line by line.

![A made-up bidding war](docs/compete.png)

All of this is plain code in your browser. It's free and there's no account.

### With your own Claude key

Add a Claude API key and Claude can also search the web for dealers and listed deals, read messy replies and photos of quotes, and pick the next move. You still check and send every message. The key goes only from your browser to Claude, and it's forgotten when you close the tab unless you ask to keep it. Anthropic bills you for what you use. The page uses Claude Opus 5.6, which needs an account with normal 30-day data retention.

## The Claude plugin

The page writes the messages and you send them. The plugin goes further: Claude finds the dealers, sends the messages from your own email, fills in dealer web forms, reads the replies and runs the rounds. You approve every message before it goes out.

In Claude Code:

```
/plugin install car-deal-negotiator --marketplace impriyansh/Car-Deal-Negotiator
```

In the Claude app, open **Customize**, then **Plugins**, choose **Add**, then **Add marketplace**, and paste this repo's address. Then say something like "Get me the best lease on a 2027 RAV4 XLE within 50 miles of 62701".

There's more in the [plugin's README](plugin/README.md).

## How offers are compared

- **Lease:** everything you pay over the whole lease, including what's due at signing and tax, divided by the months. Moving money from the payment to the first day doesn't change it.
- **Purchase:** the out-the-door price, with every tax and fee.

A new round starts only when the best offer drops by at least $3 a month on a lease or $50 on a purchase. Otherwise dealers could trade one-dollar cuts forever. A dealer's newest full quote is the one that counts, even if it went up. The bidding is over when every other dealer has passed, gone quiet or failed to get lower.

An offer with something missing, such as the miles or the amount due at signing, isn't ranked. The board asks for what's missing instead of guessing.

The interest rate is worked back from the payment with the standard lease formula, and the tests check it against a worked example from Edmunds. Sales tax rules differ by state, so treat every number as an estimate and go by the contract. This isn't financial advice.

## It stays honest

It only mentions offers that are really on your board, never says which dealer made them, and never invents a deadline or a rival. Advertised prices are marked as ads and don't count as offers.

## Privacy

The page has no server, no account and no tracking. Your quotes stay in your browser, and go to Claude only if you turn on the AI with your own key. Here's the [full text](https://impriyansh.github.io/Car-Deal-Negotiator/privacy.html), plugin included. To report a security problem, see [SECURITY.md](SECURITY.md).

This is an independent project. It isn't made or endorsed by Anthropic.

## Run it yourself

You need Node.js 22 or newer.

```
npm install
npm run dev
```

| Command | What it does |
| --- | --- |
| `npm test` | Tests the math, the quote reader, the bidding rules and the plugin's script |
| `npm run build` | Builds the page into `dist/` |
| `npm run check:ui` | Uses the built page in a real browser at six sizes, with canned answers in place of Claude. Needs Playwright with Chromium. `BROWSER=webkit` runs it in Safari's engine |
| `npm run build:plugin` | Rebuilds the plugin's script after a change in `src/` |

## What's in here

```
src/math.js       lease and loan math
src/reader.js     finds the numbers in a dealer's message
src/checks.js     what's worth pushing on, and the paperwork check
src/rounds.js     the bidding rules
src/messages.js   the messages to dealers
src/dealers.js    finds dealers near a ZIP code
src/ai.js         the optional AI, with its tools
src/view*.js      the three pages
src/cli.js        the same rules as a command line tool, for the plugin
plugin/           the Claude plugin
public/dealers/   the list of dealers, one file per make
tools/            makes that list
```

## Where the dealer list comes from

The list has about 18,000 US stores that sell new cars. It's made from the open [Overture Maps](https://overturemaps.org) places data by [make-dealers.py](tools/make-dealers.py), and the [sources and licenses](public/dealers/SOURCES.md) are next to it. It comes with the page, so your ZIP code never leaves your browser. About one store in eight has a shared sales email in the data. For the rest you get the website or phone number, and the message goes in their contact form. GitHub rebuilds the list every month, and stops if it comes out much smaller than before. It isn't complete, and some stores may have moved or closed.

## Where the advice comes from

- [FTC: financing or leasing a car](https://consumer.ftc.gov/articles/financing-or-leasing-car)
- [FTC: dealers can't charge you for add-ons you don't want](https://consumer.ftc.gov/consumer-alerts/2024/08/car-dealerships-cant-charge-you-add-ons-you-dont-want)
- [Edmunds: negotiating 101](https://www.edmunds.com/car-buying/negotiating-101.html)
- [Edmunds: when a deal really does end today](https://www.edmunds.com/car-buying/when-you-shouldnt-sleep-on-a-car-deal.html)
- [Jalopnik: dealers don't need your credit to give you a price](https://jalopnik.com/1733417642)
- [AARP: insider secrets from a car salesman](https://www.aarp.org/auto/car-buying/insider-secrets-from-top-car-salesman/), for cars that turn out to be "sold"

These projects had ideas worth learning from. No code was copied.

- [car-lease-negotiator](https://github.com/assafkip/car-lease-negotiator): spotting a marked-up rate, and planning for a no
- [autoscout-ai](https://github.com/DrEGenius-coder/autoscout-ai): playing offers against each other in rounds, and asking before sending
- [dales-auto-agent](https://github.com/zel701/dales-auto-agent): a demo with made-up dealers
- [used-car-purchase](https://github.com/amgray19/used-car-purchase): checking the final paperwork line by line
- [car-dealer-fees](https://github.com/jimmysturdivent1/car-dealer-fees): sorting fees into real ones and extras
- [Agentic-Car-Auditor](https://github.com/sanjay-s22/Agentic-Car-Auditor): asking for a missing number instead of guessing
- [leasescout](https://github.com/nintynine0/leasescout): judging a lease by its monthly cost as a share of MSRP

The sample quotes, the example dealers and their prices are all made up.

## License

[MIT](LICENSE)
