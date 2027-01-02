// Runs inside the page and lists any words that are squeezed, cut off or on top of each other.
export function layoutProblems() {
  const found = [];
  const shown = (el) => el.checkVisibility() && !el.closest(".sr, .skip, #toast");
  const say = (what, el) => found.push(`${what}: "${el.textContent.trim().slice(0, 40)}"`);
  const words = [];
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walk.nextNode()) {
    const el = walk.currentNode.parentElement;
    const text = walk.currentNode.data.trim();
    if (!text || !shown(el) || el.closest("script, style, svg, textarea, option")) continue;
    const range = document.createRange();
    range.selectNodeContents(walk.currentNode);
    const boxes = [...range.getClientRects()].filter((b) => b.width > 0 && b.height > 0);
    // A long dealer name is cut after two lines on purpose, so skip the lines that are hidden.
    const clip = el.closest(".name")?.getBoundingClientRect();
    if (clip) boxes.splice(0, boxes.length, ...boxes.filter((b) => b.bottom <= clip.bottom + 4));
    if (!boxes.length) { say("no room for", el); continue; }
    // Many lines with only a few letters on each means the box is far too narrow.
    const lines = new Set(boxes.map((b) => Math.round(b.top))).size;
    if (lines > 3 && text.length / lines < 6) say("squeezed", el);
    else if (lines > 1 && /^[A-Za-z]{2,16}$/.test(text)) say("broken in the middle", el);
    const box = el.closest(".card, .conv, .bubble, .quote, .me, .verdict, .person, button, .button");
    const edge = box?.getBoundingClientRect() ?? { left: 0, right: window.innerWidth };
    if (el.closest(".people") && el.closest(".people").scrollWidth > el.closest(".people").clientWidth) continue; // a row you can swipe
    const inMargin = el.closest(".pen"); // red notes may sit outside the bubble
    if (boxes.some((b) => b.right > window.innerWidth + 1 || b.left < -1 || (!inMargin && (b.right > edge.right + 1 || b.left < edge.left - 1)))) say("sticks out", el);
    // The bar with the example's buttons stays on screen and is meant to cover what scrolls under it.
    if (el.closest(".demo")) continue;
    // A line's box has empty space above and below the letters, so only compare the middle half.
    words.push(...boxes.map((b) => ({ el, b: { left: b.left, right: b.right, top: b.top + b.height / 4, bottom: b.bottom - b.height / 4 } })));
  }
  for (const el of document.querySelectorAll("input, select, textarea")) if (shown(el)) words.push({ el, b: el.getBoundingClientRect(), field: true });
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j < words.length; j++) {
      const [x, y] = [words[i], words[j]];
      if (x.el === y.el || x.el.contains(y.el) || y.el.contains(x.el)) continue;
      const wide = Math.min(x.b.right, y.b.right) - Math.max(x.b.left, y.b.left);
      const high = Math.min(x.b.bottom, y.b.bottom) - Math.max(x.b.top, y.b.top);
      if (wide > 3 && high > 3) found.push(`overlap: "${(x.el.textContent || x.el.value).trim().slice(0, 30)}" and "${(y.el.textContent || y.el.value).trim().slice(0, 30)}"`);
    }
  }
  return [...new Set(found)];
}
