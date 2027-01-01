// A made-up bidding war, so anyone can see how the rounds work.
// The dealers, the car and all the numbers are invented.
export const SAMPLE_LEASE = `Thanks for reaching out! Here's the lease on the 2027 Example Trail SUV:

MSRP: $46,800
Selling price: $44,650
Lease cash: $1,000
Acquisition fee: $695
Doc fee: $85
Title & registration: $540
Nitrogen tires: $249
Paint protection: $995
Residual: 59%
Money factor: .00265
36 months, 10,000 miles per year
Monthly payment: $716 including tax
Tax rate 8%
Total due at signing: $2,999

This price is good today only. When can you come in?`;

export const SAMPLE_BUY = `Here's your quote on the 2027 Example Commuter Sedan.

MSRP: $31,400
Sale price: $30,650
Doc fee: $399
Title and registration: $385
VIN etching: $299
Sales tax: $2,191
Out the door: $34,219
Down payment: $3,000
72 months at 7.49% APR, $559 per month

That's the best price we can do.`;

export const SAMPLE_WANT = { kind: "lease", year: "2027", make: "Example", model: "Trail SUV", trim: "", packages: "the cold weather package", color: "", zip: "", radius: 50, months: 36, miles: 10000, taxRate: 8, name: "" };

const q = (rows) => rows.join("\n");
export const DEMO_DEALERS = ["Northside Motors", "Lakeview Auto", "Hilltop Cars", "Riverside Auto"];

// Each step is either "send the next round" or one dealer's answer.
export const DEMO_STEPS = [
  { send: true },
  { from: 0, text: q(["Hi! For the Trail SUV:", "MSRP $46,800, selling price $44,900", "36 months / 10k miles", "$629/mo including tax, $2,800 due at signing"]) },
  { from: 1, text: "Great choice! When can you come in? We'll go over the numbers in person." },
  { from: 2, text: q(["Lease quote, 36 months, 10,000 miles per year", "MSRP $47,100", "Selling price $44,100", "Monthly payment $598 including tax", "Total due at signing $2,500"]) },
  { from: 3, text: q(["We can do $575 a month including tax", "MSRP $46,800", "36 months, 10k miles"]) },
  { send: true },
  { from: 3, text: "Total due at signing is $4,900. Everything else is the same." },
  { from: 0, text: "I talked to my manager. $579/mo including tax, $2,500 due at signing, same terms." },
  { from: 1, text: q(["OK, here you go:", "36 months, 10,000 miles per year", "$569 a month including tax", "$2,400 due at signing"]) },
  { send: true },
  { from: 3, text: "We can't beat that. Good luck with the car!" },
  { from: 2, text: "Let me sharpen my pencil. $549/mo including tax and $2,400 due at signing, same miles and term." },
  { from: 0, text: "That's lower than we can go. I'd take that deal." },
  { send: true },
  { from: 1, text: "We can't beat $549. You got a good one." },
];
