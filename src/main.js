import "@fontsource/nunito/latin-400.css";
import "@fontsource/nunito/latin-700.css";
import "@fontsource/baloo-2/latin-700.css";
import "@fontsource/gochi-hand/latin-400.css";
import "./style.css";
import { showCheck } from "./viewCheck.js";
import { showCompete } from "./viewCompete.js";
import { showSign } from "./viewSign.js";

const names = ["check", "compete", "sign"];
const tab = (n) => document.getElementById(`tab-${n}`);

function open(name, focus = false) {
  for (const n of names) {
    const on = n === name;
    tab(n).setAttribute("aria-selected", on);
    tab(n).tabIndex = on ? 0 : -1;
    document.getElementById(`view-${n}`).hidden = !on;
  }
  if (focus) tab(name).focus();
  history.replaceState(null, "", name === "check" ? location.pathname + location.search : `#${name}`);
}

names.forEach((n, i) => {
  tab(n).addEventListener("click", () => open(n));
  tab(n).addEventListener("keydown", (e) => {
    const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (move) open(names[(i + move + names.length) % names.length], true);
  });
});

const compete = showCompete(document.getElementById("view-compete"), {
  onCheck(quote) {
    check.load(quote);
    open("check");
    document.querySelector("#view-check .results").scrollIntoView();
  },
});
const check = showCheck(document.getElementById("view-check"), {
  // "Make others beat this" carries the checked quote over to the bidding page.
  onCompete(quote, written) {
    compete.addChecked(quote, written);
    open("compete");
    window.scrollTo({ top: 0 });
  },
  onBack() { open("compete"); window.scrollTo({ top: 0 }); },
  onExample() {
    compete.startDemo();
    open("compete");
    window.scrollTo({ top: 0 });
  },
});
showSign(document.getElementById("view-sign"), { agreed: compete.bestQuote });

const fromLink = () => { const n = location.hash.slice(1); if (names.includes(n)) open(n); };
window.addEventListener("hashchange", fromLink);
fromLink();
