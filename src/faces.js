// The cartoon dealers. Each one gets a face that stays the same, and a mood that
// changes with the bidding: happy in front, sweating behind, and gone quiet when out.
import { h } from "./dom.js";

const LOOKS = [
  { skin: "#c98a5e", hair: "#2c1d16", jacket: "#1f6f5c", style: "bun" },
  { skin: "#f0c3a0", hair: "#8a4b21", jacket: "#2f5fb3", style: "mustache" },
  { skin: "#8a5636", hair: "#17120f", jacket: "#7b3fa0", style: "short" },
  { skin: "#f3cfb3", hair: "#a39b93", jacket: "#b5562b", style: "bald" },
  { skin: "#e5b088", hair: "#c9562e", jacket: "#28506b", style: "long" },
  { skin: "#6f4529", hair: "#1b1411", jacket: "#b08a1c", style: "curly" },
  { skin: "#f5d3b8", hair: "#3b2a20", jacket: "#8c2f45", style: "glasses" },
  { skin: "#b87a4e", hair: "#241a15", jacket: "#4c6b2f", style: "beard" },
];

const MOODS = {
  happy: '<circle cx="41" cy="42" r="3"/><circle cx="59" cy="42" r="3"/><path d="M40 53q10 11 20 0z" fill="#fff" stroke="#222" stroke-width="2.5" stroke-linejoin="round"/>',
  fine: '<circle cx="41" cy="42" r="3"/><circle cx="59" cy="42" r="3"/><path d="M42 55q8 5 16 0" stroke="#222" stroke-width="3" fill="none" stroke-linecap="round"/>',
  worried: '<circle cx="41" cy="43" r="3"/><circle cx="59" cy="43" r="3"/><path d="M36 37l8-4M64 37l-8-4" stroke="#222" stroke-width="3" stroke-linecap="round"/><path d="M42 57q4-4 8 0t8 0" stroke="#222" stroke-width="3" fill="none" stroke-linecap="round"/><path class="sweat" d="M76 24c5 8 5 13 0 13s-5-5 0-13z" fill="#4cb7e8"/>',
  out: '<path d="M37 43h8M55 43h8" stroke="#222" stroke-width="3" stroke-linecap="round"/><path d="M42 59q8-6 16 0" stroke="#222" stroke-width="3" fill="none" stroke-linecap="round"/>',
};

function hairOf({ hair, style }) {
  const top = `<path d="M26 42c-2-22 10-30 25-30s26 9 23 30c-4-10-8-15-14-17-8 5-24 4-28 5-3 3-5 7-6 12z" fill="${hair}"/>`;
  if (style === "bald") return `<path d="M28 40c-3 10 0 14 2 16l2-16zM72 40c3 10 0 14-2 16l-2-16z" fill="${hair}"/>`;
  if (style === "bun") return `<circle cx="50" cy="11" r="10" fill="${hair}"/>${top}`;
  if (style === "mustache") return `${top}<path d="M38 52q6-6 12 0 6-6 12 0-6 5-12 2-6 3-12-2z" fill="${hair}"/>`;
  if (style === "curly") return [[30, 30], [36, 20], [46, 14], [57, 14], [66, 21], [71, 31]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="${hair}"/>`).join("");
  if (style === "glasses") return `${top}<g fill="none" stroke="#222" stroke-width="2.5"><circle cx="40" cy="42" r="8"/><circle cx="60" cy="42" r="8"/><path d="M48 42h4"/></g>`;
  if (style === "beard") return `${top}<path d="M28 46c0 18 8 25 22 25s22-7 22-25c-3 6-6 5-10 4-8-2-16-2-24 0-4 1-7 2-10-4z" fill="${hair}"/>`;
  return top;
}

// "look" is just a number, so a dealer keeps the same face after a reload.
export function face(look, mood = "fine") {
  const l = LOOKS[Math.abs(look) % LOOKS.length];
  const el = h("span", { class: `face ${mood}`, "aria-hidden": "true" });
  // This is the only place that builds a picture from text, and all of that text is in this file.
  el.innerHTML = `<svg viewBox="0 0 100 100"><path d="M12 100c2-24 18-30 38-30s36 6 38 30z" fill="${l.jacket}"/><path d="M42 70l8 10 8-10-2 30H44z" fill="#fff"/><path d="M47 79h6l3 21H44z" fill="#c9321f"/><rect x="42" y="58" width="16" height="16" rx="7" fill="${l.skin}"/>${l.style === "long" ? `<path d="M26 40c-4 20-2 32 2 38h44c4-6 6-18 2-38z" fill="${l.hair}"/>` : ""}<ellipse cx="50" cy="42" rx="22" ry="25" fill="${l.skin}"/>${hairOf(l)}${l.style === "beard" ? '<ellipse cx="50" cy="56" rx="11" ry="7" fill="#e9b894"/>' : ""}${MOODS[mood]}</svg>`;
  return el;
}
