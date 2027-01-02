# Car Deal Negotiator, the Claude plugin

Tell Claude the car you want and how far you'd drive. It finds dealers near you, asks each one for a full written quote, compares them on one all-in number, and keeps asking the others to beat the best offer until nobody can.

You see and approve every message before it goes out. Claude never makes up an offer, never shares your phone number without asking, and stops before any credit application, deposit or signature.

## Install

In Claude Code: `/plugin install car-deal-negotiator --marketplace impriyansh/Car-Deal-Negotiator`

In the Claude app: open Customize, then Plugins, choose Add, then Add marketplace, and paste `https://github.com/impriyansh/Car-Deal-Negotiator`.

## Try saying

- "Get me the best lease on a 2027 RAV4 XLE within 50 miles of 62701"
- "Is this quote fair?" with the quote pasted in
- "Check my replies and run the next round"
- "Compare this contract with what we agreed"

## What it works with

- **Email:** connect Gmail or another mailbox in Claude so it can send and read replies. Without one, it writes the messages and you send them.
- **Hourly reply check:** if you say yes and your app can run scheduled tasks, Claude looks for dealer replies once an hour and drafts the answers. It never sends anything by itself, and it stops when the deal is done or you say so.
- **Dealer web forms:** Claude fills them in if it has a browser, such as Claude in Chrome. It tells you what each form makes you agree to before it asks for your yes. If not, you get the link and the text to paste.
- **Node.js:** runs the small script that does the math. It works offline, except for one thing: it can download the web page's dealer list, to check that the search didn't miss anyone.

## What happens to your data

- **Saved on your computer:** the car you want, your ZIP code, your first name, the dealers, their quotes and what was sent. It's all in one file, `car-deal.json`, in your working folder. Delete the file and it's gone.
- **Sent to dealers, after you say yes:** the messages you approved. A web form also gets your name and email. Your phone number goes only if you agree to it for that form.
- **Searched on the web:** the car, and your area, to find dealers, offers and the local tax rate.
- **Downloaded from the web page:** the list of dealers for your make. Your ZIP code isn't sent.
- **Seen by Claude:** everything in the conversation, like any other chat. Your own Claude settings decide how long it's kept.

The people who made this plugin get none of it. There's no account, no tracking and no server. The full text is in the [privacy policy](https://impriyansh.github.io/Car-Deal-Negotiator/privacy.html).

## Good to know

- Every number is an estimate, and this isn't financial or legal advice. Go by the final contract.
- Claude writes the messages and can make mistakes, so read each one before you approve it.
- This is an independent project. It isn't made or endorsed by Anthropic.

## If something goes wrong

- **"Node isn't installed":** get it from [nodejs.org](https://nodejs.org), version 22 or newer, or use the [web page](https://impriyansh.github.io/Car-Deal-Negotiator/) instead.
- **No email goes out:** check that your mailbox is connected in Claude. Until it is, copy each message and send it yourself.
- **A dealer's form won't work:** some block automatic filling. Claude gives you the link and the text to paste.
- **A number looks wrong:** tell Claude the right one, and it fixes the board.

## Help and security

Ask a question or report a bug in the [issues](https://github.com/impriyansh/Car-Deal-Negotiator/issues). Leave out your real quotes and contact details, because issues are public. For a security problem, follow [SECURITY.md](https://github.com/impriyansh/Car-Deal-Negotiator/blob/main/SECURITY.md).
