// SerpSignal Page Watcher - shows only what changed (used by app.js).
// Changed words are highlighted; list fields show Added / Removed / Changed items.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const LIST_FIELDS = new Set(["h1", "h2", "ctas", "pricing", "schema"]);

const words = (s) => String(s ?? "").split(/(\s+)/).filter((w) => w !== "");
function wordDiff(a, b) {
  const A = words(a), B = words(b);
  if (A.length * B.length > 250000) return [{ t: "del", s: a }, { t: "add", s: b }];
  const dp = Array.from({ length: A.length + 1 }, () => new Uint16Array(B.length + 1));
  for (let i = A.length - 1; i >= 0; i--) for (let j = B.length - 1; j >= 0; j--)
    dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = []; let i = 0, j = 0;
  const push = (t, s) => (out.length && out[out.length - 1].t === t ? (out[out.length - 1].s += s) : out.push({ t, s }));
  while (i < A.length && j < B.length) {
    if (A[i] === B[j]) { push("same", A[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) push("del", A[i++]);
    else push("add", B[j++]);
  }
  while (i < A.length) push("del", A[i++]);
  while (j < B.length) push("add", B[j++]);
  return out;
}
const overlap = (a, b) => {
  const A = new Set(String(a).toLowerCase().split(/\W+/).filter(Boolean));
  const B = String(b).toLowerCase().split(/\W+/).filter(Boolean);
  return B.length ? B.filter((w) => A.has(w)).length / Math.max(A.size, B.length) : 0;
};
const asList = (v, field) => {
  if (Array.isArray(v)) return v.map(String);
  if (!LIST_FIELDS.has(field)) return null;
  return v == null || v === "" ? [] : String(v).split(" · ").map((x) => x.trim()).filter(Boolean);
};

export function explain(change) {
  const ol = asList(change.old, change.field), nl = asList(change.new, change.field);
  if (ol && nl) {
    const removed = ol.filter((x) => !nl.includes(x));
    const added = nl.filter((x) => !ol.includes(x));
    const rows = [], used = new Set();
    for (const r of removed) {
      let best = -1, score = removed.length === 1 && added.length === 1 ? -1 : 0.34; // one-for-one swaps always pair
      added.forEach((a, k) => { if (!used.has(k)) { const s = overlap(r, a); if (s > score) { score = s; best = k; } } });
      if (best >= 0) { used.add(best); rows.push({ kind: "changed", old: r, new: added[best] }); }
      else rows.push({ kind: "removed", text: r });
    }
    added.forEach((a, k) => { if (!used.has(k)) rows.push({ kind: "added", text: a }); });
    if (!rows.length && ol.join() !== nl.join()) rows.push({ kind: "changed", old: "Same items, new order", new: nl.join(" · ") });
    return rows;
  }
  return [{ kind: "changed", old: String(change.old ?? ""), new: String(change.new ?? "") }];
}

function changedHtml(oldS, newS) {
  if (!oldS) return `<div class="ln"><span class="lab">Added</span><ins>${esc(newS)}</ins></div>`;
  if (!newS) return `<div class="ln was"><span class="lab">Before</span><del>${esc(oldS)}</del></div><div class="ln"><span class="lab">After</span><i>(now empty)</i></div>`;
  const parts = wordDiff(oldS, newS);
  const before = parts.filter((p) => p.t !== "add").map((p) => (p.t === "del" ? `<del>${esc(p.s)}</del>` : esc(p.s))).join("");
  const after = parts.filter((p) => p.t !== "del").map((p) => (p.t === "add" ? `<ins>${esc(p.s)}</ins>` : esc(p.s))).join("");
  return `<div class="ln was"><span class="lab">Before</span>${before}</div><div class="ln"><span class="lab">After</span>${after}</div>`;
}

export function changeHtml(change) {
  return explain(change).map((r) => {
    if (r.kind === "added") return `<div class="ln plus"><b>+ Added</b> ${esc(r.text)}</div>`;
    if (r.kind === "removed") return `<div class="ln minus"><b>− Removed</b> <s>${esc(r.text)}</s></div>`;
    return `<div class="pair">${changedHtml(r.old, r.new)}</div>`;
  }).join("");
}
