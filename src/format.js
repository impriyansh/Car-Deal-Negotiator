// Small helpers for showing numbers the way people write them.
export const money = (n) => (n < 0 ? "-" : "") + "$" + Math.abs(Math.round(n)).toLocaleString("en-US");
export const percent = (n, digits = 1) => `${Number(n.toFixed(digits))}%`;
export const has = (n) => typeof n === "number" && Number.isFinite(n);
