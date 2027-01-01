// A tiny helper for building the page. Text always goes in as plain text,
// so nothing a dealer writes can ever run as code.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && !["list", "for", "type", "spellcheck"].includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const fill = (el, ...children) => el.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));

let nextId = 0;
export const newId = (prefix = "f") => `${prefix}-${++nextId}`;

// Show a short note at the bottom of the screen, and read it out for screen readers.
let timer;
export function toast(text) {
  const el = document.getElementById("toast");
  el.textContent = text;
  el.classList.add("on");
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove("on"), 2600);
}

export async function copyText(text, box) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Some in-app browsers block the clipboard, so we select the text and try the old way.
    box?.focus();
    box?.select();
    if (!document.execCommand?.("copy")) return toast("Press and hold the message to copy it");
  }
  toast("Copied");
}
