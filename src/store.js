// Remembers the person's work in this browser. Some browsers block this
// (private windows, for example), so the page has to work without it too.
const KEY = "car-deal-negotiator";
const AI_KEY = "car-deal-negotiator-key";

const read = (box, name) => { try { return box().getItem(name); } catch { return null; } };
const write = (box, name, value) => { try { value === null ? box().removeItem(name) : box().setItem(name, value); return true; } catch { return false; } };
const local = () => window.localStorage;
const session = () => window.sessionStorage;

export const emptyBoard = () => ({ want: { kind: "lease", months: 36, miles: 10000, radius: 50 }, dealers: [], deals: [], replyIn: 2, demo: null });

export function loadBoard() {
  try {
    const b = JSON.parse(read(local, KEY));
    if (b && Array.isArray(b.dealers) && b.want) return { ...emptyBoard(), ...b };
  } catch { /* what was saved can't be read, so start fresh */ }
  return emptyBoard();
}
export const saveBoard = (b) => write(local, KEY, JSON.stringify(b));

// The key is forgotten when the tab closes, unless the person asks us to keep it.
export const loadKey = () => read(session, AI_KEY) ?? read(local, AI_KEY) ?? "";
export const keyIsKept = () => read(local, AI_KEY) !== null;
export function saveKey(key, keep) {
  write(session, AI_KEY, key || null);
  write(local, AI_KEY, key && keep ? key : null);
}
