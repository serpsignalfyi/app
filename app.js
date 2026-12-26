// SerpSignal Page Watcher - the app people use.
// Sign in with Google, add up to 5 competitor pages, see what changed.
import { changeHtml } from "./changes.js?v=12";
const MAX = 5;
const CHECK_NOW_URL = "https://api.serpsignal.fyi/check-now";
const FEEDBACK_URL = "https://api.serpsignal.fyi/feedback";
const FRESH_MS = 10 * 60 * 1000;      // a just-added or just-requested page shows "checking…" for up to 10 minutes
const CHECK_GAP_MS = 5 * 60 * 1000;   // "Check now" at most once every 5 minutes per page
const DAY_MS = 24 * 3600 * 1000;
const LOGO = "https://serpsignal.fyi/apple-touch-icon.png";
const $app = document.getElementById("app");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ms = (t) => (t && t.toMillis ? t.toMillis() : t || 0);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const shortUrl = (u) => String(u).replace(/^https?:\/\/(www\.)?/, "");
let usageHit = () => {};               // set once signed in (live mode): counts feature use for the admin dashboard
const track = (name, p = {}) => {
  try { gtag("event", name, p); } catch { /* fine */ }
  try { usageHit(name.replace(/^pw_/, "")); } catch { /* never block the app */ }
};
const ago = (t) => {
  if (!t) return "not checked yet";
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`;
};
const until = (t) => {
  const m = Math.round((t - Date.now()) / 60000);
  if (m <= 60) return "within the hour";
  return `in ~${Math.round(m / 60)} h`;
};
const day = (t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const FIELD_NAMES = { title: "Title", description: "Meta description", canonical: "Canonical", robots: "Robots", h1: "H1", h2: "H2 headings", ctas: "Buttons / CTAs", pricing: "Pricing text", schema: "Schema types", words: "Word count" };
const fieldName = (f) => FIELD_NAMES[f] || f;
const TRACKED = [
  ["Title", "The page title shown in Google results and the browser tab."],
  ["Meta description", "The short summary under the title in Google results."],
  ["H1 / H2 headings", "The main headline and section headings: often the first sign of new messaging."],
  ["Buttons / CTAs", "Button text like \"Start free\" or \"Book a demo\", added, removed or reworded."],
  ["Prices", "Any price text on the page, like \"$19/mo\" or \"Free for 3 users\"."],
  ["Schema", "The structured data types (Product, FAQ, Review…) the page tells Google about."],
  ["Canonical", "Which address the page says is the main version: changes can mean a move or merge."],
  ["Robots", "Whether the page asks Google to index it or follow its links."],
];
const draft = { picks: [], other: "", topic: "Question", msg: "", wDone: false, fDone: false }; // keeps typing safe across refreshes
const WISH = ["Images", "Word count", "Internal links", "Page speed", "Reviews / ratings", "Job posts", "Blog posts", "Screenshots"];
// Day / Night / Auto, remembered in this browser
const getTheme = () => { try { return localStorage.getItem("ssTheme") || "auto"; } catch { return "auto"; } };
const applyTheme = (t) => {
  const dark = t === "night" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
};
applyTheme(getTheme());
try { matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(getTheme())); } catch { /* fine */ }

const requested = {};                 // watchId -> time "Check now" was pressed (this browser only)
let openMenu = null;                  // which ⋯ menu is open

// ---------- signed out ----------
function signInScreen(onSignIn, error) {
  $app.className = "out";
  $app.innerHTML = `
    <header class="top"><a class="logo" href="https://serpsignal.fyi/"><img src="${LOGO}" alt="" width="30" height="30">SerpSignal <span class="tag">Page Watcher · beta</span></a></header>
    <section class="hero">
      <h1>Know when a competitor <em>changes a page</em></h1>
      <p class="sub">Add up to 5 competitor pages. We check them every day and show you exactly what changed: only the changed words, before and after.</p>
      <ul class="ticks">
        <li>Titles, meta descriptions, H1 and H2 headings</li>
        <li>Buttons and CTAs, prices, schema, canonical and robots</li>
        <li>One email a day when something changes. Free while in beta, no card.</li>
      </ul>
      <button class="btn" id="signin">Sign in with Google</button>
      ${error ? `<p class="err">${esc(error)}</p>` : ""}
      <p class="hint">We only store your email (for change alerts) and the pages you add. <a href="https://serpsignal.fyi/privacy.html">Privacy</a></p>
    </section>
    <footer class="foot"><a href="https://serpsignal.fyi/privacy.html">Privacy</a> · <a href="https://serpsignal.fyi/terms.html">Terms</a> · <a href="mailto:hello@serpsignal.fyi">Contact</a></footer>`;
  document.getElementById("signin").onclick = onSignIn;
}

// ---------- signed in ----------
function statusOf(w) {
  const asked = requested[w.id] && Date.now() - requested[w.id] < FRESH_MS && (!w.lastChecked || ms(w.lastChecked) < requested[w.id]);
  const fresh = !w.lastChecked && Date.now() - (ms(w.createdAt) || Date.now()) < FRESH_MS;
  if (asked || fresh) return { cls: "ck pulse", text: "checking…", busy: true };
  if (!w.lastChecked) return { cls: "ck", text: "queued", busy: false };
  if (w.lastStatus === "ok") return { cls: "ok", text: "✓ checked", busy: false };
  return { cls: "bad", text: w.lastStatus === "blocked" ? "blocked" : "error", busy: false };
}
const canCheck = (w) => {
  const s = statusOf(w);
  return !s.busy && Date.now() - Math.max(ms(w.lastChecked), requested[w.id] || 0) >= CHECK_GAP_MS;
};

const withUtm = (u) => {
  try {
    const x = new URL(u);
    x.searchParams.set("utm_source", "serpsignal");
    x.searchParams.set("utm_medium", "page_watcher");
    x.searchParams.set("utm_campaign", "open_page");
    return x.toString();
  } catch { return u; }
};
const expanded = new Set();
const POLICY_V = 2;
const policySeen = () => { try { return Number(localStorage.getItem("ssPolicySeen")) >= POLICY_V; } catch { return true; } };           // which page cards are opened up

const oneChange = (c, { showPage } = {}) => `<div class="change">
    <div class="head"><span>${showPage ? esc(c.label || host(c.url)) : ""}</span><span>${day(ms(c.detectedAt))}</span></div>
    <div class="field">${esc(c.fieldLabel || fieldName(c.field))}</div>${changeHtml(c)}</div>`;
const snapshotHtml = (snap = {}) => `<div class="snapbox"><div class="snaptitle">What we saw on the last check</div>
  <dl class="snapshot">
    <dt>Title</dt><dd>${esc(snap.title) || "<i>none</i>"}</dd>
    <dt>Meta description</dt><dd>${esc(snap.description) || "<i>none</i>"}</dd>
    <dt>H1</dt><dd>${esc((snap.h1 || []).join(" · ")) || "<i>none</i>"}</dd>
    <dt>Buttons</dt><dd>${esc((snap.ctas || []).join(" · ")) || "<i>none</i>"}</dd>
    <dt>Prices</dt><dd>${esc((snap.pricing || []).join(" · ")) || "<i>none found</i>"}</dd>
    <dt>Schema</dt><dd>${esc((snap.schema || []).join(", ")) || "<i>none</i>"}</dd>
  </dl></div>`;

const cardChange = (c) => `<div class="change"><div class="chead"><span class="field">${esc(c.fieldLabel || fieldName(c.field))}</span><span class="cdate">${day(ms(c.detectedAt))}</span></div>${changeHtml(c)}</div>`;

function pageCard(w, changes) {
  const s = statusOf(w), ok = canCheck(w), mine = changes.filter((c) => c.watchId === w.id);
  const open = expanded.has(w.id), n = mine.length;
  const latest = mine[0];
  const isNew = latest && Date.now() - ms(latest.detectedAt) < DAY_MS;
  const meta = !w.lastChecked ? (s.busy ? "First check is running, about a minute" : "Waiting for the first check")
    : `Checked ${ago(ms(w.lastChecked))} · next check ${until(ms(w.lastChecked) + DAY_MS)}`;
  const toggle = (label) => `<button class="more" data-toggle="${esc(w.id)}">${label}</button>`;
  let body = "";
  if (open) {
    body = `${n ? `<div class="hist">${mine.map(cardChange).join("")}</div>` : ""}
      ${w.snapshot ? snapshotHtml(w.snapshot) : ""}${toggle("Hide ▴")}`;
  } else if (latest) {
    body = `<div class="latest">${cardChange(latest)}</div>${toggle(n > 1 ? `See all ${n} changes ▾` : "See what we saw on the page ▾")}`;
  }
  return `<article class="pcard ${n ? "" : "quiet"}">
    <div class="ptop">
      <div class="pinfo"><div class="pn">${isNew ? `<span class="dot" title="Changed in the last 24 hours"></span>` : ""}${esc(w.label || host(w.url))}
          ${n ? `<span class="pill cnt">${n} change${n === 1 ? "" : "s"}</span>` : ""}
          ${s.cls === "ok" ? "" : `<span class="pill ${s.cls}">${s.text}</span>`}</div>
        <div class="pu">${esc(shortUrl(w.url))}</div>
        <div class="pmeta">${esc(meta)}${!n && w.snapshot && !open ? ` · ${toggle("Peek ▾")}` : ""}</div>
        ${w.lastError ? `<div class="pu err-t">${esc(w.lastError)}</div>` : ""}</div>
      <div class="acts">
        <button class="btn l" data-check="${esc(w.id)}" ${ok ? "" : "disabled"} title="${ok ? "Check this page now" : "You can check again a few minutes after the last check"}">↻ Check now</button>
        <div class="menu-wrap"><button class="dots" data-menu="${esc(w.id)}" aria-label="More">⋯</button>
          ${openMenu === w.id ? `<div class="menu"><a href="${esc(withUtm(w.url))}" target="_blank" rel="noopener" data-open>Open page ↗</a><button class="danger" data-del="${esc(w.id)}">Remove</button></div>` : ""}</div>
      </div>
    </div>
    ${body ? `<div class="pbody">${body}</div>` : ""}
  </article>`;
}

function pageList(watches, live, state) {
  const latestOf = (w) => Math.max(0, ...live.filter((c) => c.watchId === w.id).map((c) => ms(c.detectedAt)));
  const sorted = [...watches].sort((a, b) => latestOf(b) - latestOf(a) || ms(a.createdAt) - ms(b.createdAt));
  const changed = sorted.filter((w) => latestOf(w)), quiet = sorted.filter((w) => !latestOf(w));
  const pf = state.pf || "all";
  const show = pf === "changed" ? changed : pf === "quiet" ? quiet : sorted;
  const tab = (k, label, n) => `<button class="${pf === k ? "on" : ""}" data-pf="${k}">${label} <span>${n}</span></button>`;
  return `<div class="pfilter">${tab("all", "All", sorted.length)}${tab("changed", "With changes", changed.length)}${tab("quiet", "No changes yet", quiet.length)}</div>
    ${show.length ? show.map((w) => pageCard(w, live)).join("") : `<p class="empty">${pf === "changed" ? "None of your pages have changed yet." : "Every page you watch has changes."}</p>`}
`;
}

function openModal(html, onReady) {
  const m = document.createElement("div");
  m.className = "modal";
  m.innerHTML = `<div class="mbox" role="dialog" aria-modal="true" aria-labelledby="mt">${html}</div>`;
  const prev = document.activeElement;
  const onKey = (e) => { if (e.key === "Escape") close(); };
  const close = () => { m.remove(); document.removeEventListener("keydown", onKey); if (prev && prev.focus) prev.focus(); };
  m.onclick = (e) => { if (e.target === m) close(); };
  document.addEventListener("keydown", onKey);
  document.body.appendChild(m);
  m.querySelectorAll("[data-x]").forEach((b) => (b.onclick = close));
  onReady(m, close);
}
function toast(text) {
  const t = document.createElement("div");
  t.className = "toast"; t.setAttribute("role", "status"); t.textContent = text;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add("go"), 2200);
  setTimeout(() => t.remove(), 2700);
}
function emailModal(user, settings, act) {
  const sw = (id, on, title, desc) => `<label class="opt"><span class="otext"><b>${title}</b><span>${desc}</span></span>
    <input type="checkbox" id="${id}" ${on ? "checked" : ""}><span class="sw"></span></label>`;
  openModal(`<h3 id="mt">Email settings</h3>
    <p>Emails go to <b>${esc(user.email)}</b>.</p>
    <div class="opts">
      ${sw("o-alerts", settings.emailAlerts !== false, "Change alerts", "One email a day, only on days a page you watch changed.")}
      <p class="warn" id="o-warn" hidden>You won't hear when a competitor changes a page. You can still see changes here in the app.</p>
      ${sw("o-news", settings.marketingEmails === true, "Product news & offers", "New features and offers. About once a month at most.")}
    </div>
    <p class="fine">You can change these any time here. <a href="https://serpsignal.fyi/privacy.html" target="_blank" rel="noopener">Privacy</a></p>
    <p class="err" id="o-err" hidden></p>
    <div class="mact"><button class="btn l" data-x>Cancel</button><button class="btn" id="o-save">Save</button></div>`, (m, close) => {
    const a = m.querySelector("#o-alerts"), n = m.querySelector("#o-news"), warn = m.querySelector("#o-warn");
    const sync = () => (warn.hidden = a.checked);
    a.onchange = sync; sync(); a.focus();
    m.querySelector("#o-save").onclick = async (e) => {
      const b = e.currentTarget; b.disabled = true; b.textContent = "Saving…";
      try {
        await act.setEmail({ emailAlerts: a.checked, marketingEmails: n.checked });
        track("pw_email_settings", { alerts: a.checked, news: n.checked });
        close(); toast("Email settings saved");
      } catch (x) {
        console.error("Email settings save failed:", x);
        const er = m.querySelector("#o-err"); er.hidden = false; er.textContent = "Couldn't save. Please try again.";
        b.disabled = false; b.textContent = "Save";
      }
    };
  });
}

function shell(state, act) {
  const { user, watches, changes, settings } = state;
  const [hv, hsub] = location.hash.replace(/^#\/?/, "").split("/");
  const view = { plan: "plan", changes: "changes", settings: "settings" }[hv] || "pages";
  const stab = ["feedback", "tracking", "email", "appearance"].includes(hsub) ? hsub : "feedback";
  const onPlan = view === "plan";
  const full = watches.length >= MAX;
  const alertsOn = settings.emailAlerts !== false;
  const newsOn = settings.marketingEmails === true;
  const ids = new Set(watches.map((w) => w.id));
  const live = changes.filter((c) => ids.has(c.watchId));
  const nav = (v, href, icon, label, count) => `<a href="${href}" class="${view === v ? "on" : ""}"><span class="ic">${icon}</span>${label}${count != null ? `<span class="c">${count}</span>` : ""}</a>`;

  const side = `<aside>
    <a class="logo" href="#"><img src="${LOGO}" alt="" width="28" height="28">SerpSignal <span class="tag">beta</span></a>
    <nav>${nav("pages", "#", "◎", "My pages", watches.length)}${nav("changes", "#changes", "↺", "Changes", live.length)}</nav>
    <div class="sbot">
      <nav>${nav("settings", "#settings", `<i class="gear">⚙︎</i>`, "Settings")}${nav("plan", "#plan", "★", "Plan & pricing")}</nav>
      <div class="me"><span class="em" title="${esc(user.email)}">${esc(user.email)}</span><button class="out-row" id="signout"><span class="ic">↪</span>Sign out</button></div>
    </div></aside>`;

  let body;
  if (onPlan) {
    body = `      <div class="pagehead"><div><h1>Plan & pricing</h1><p class="sub">You're on the free plan while Page Watcher is in beta.</p></div></div>
      <div class="plans">
        <div class="card"><h2>Free</h2><p class="price">$0<small>/mo</small></p>
          <ul class="ticks"><li>${MAX} pages, checked once a day</li><li>Only-what-changed view</li><li>Daily email when something changes</li><li>Change history for every page</li></ul>
          <div class="used">${watches.length} of ${MAX} pages used<div class="bar"><i style="width:${Math.min(100, (watches.length / MAX) * 100)}%"></i></div></div>
          <button class="btn l wide" disabled>Your current plan</button></div>
        <div class="card feature"><h2>Pro <span class="pill ck">founding offer</span></h2><p class="price">$9<small>/mo</small> <s>$19</s></p>
          <ul class="ticks"><li>25 pages, checked every 6 hours</li><li>Screenshots of the change, Slack and webhooks</li><li>Country checks and AI "why it matters"</li><li>Price locked for life, first 50 people only</li></ul>
          <a class="btn wide" href="mailto:hello@serpsignal.fyi?subject=Founding%20spot%20for%20Pro&body=Hi%2C%20please%20save%20me%20a%20founding%20spot.">Reserve my spot</a></div>
      </div>`;
  } else if (view === "settings") {
    const t = getTheme();
    const sw = (id, on, title, desc) => `<label class="opt"><span class="otext"><b>${title}</b><span>${desc}</span></span>
      <input type="checkbox" id="${id}" ${on ? "checked" : ""}><span class="sw"></span></label>`;
    const tabs = [["feedback", "Feedback"], ["tracking", "What we track"], ["email", "Email"], ["appearance", "Appearance"]];
    const sections = {
      feedback: `<section class="card set">
        <h2>Feedback</h2>
        <p class="sub">Questions, bugs or ideas. It goes straight to us, and we'll reply to ${esc(user.email)}.</p>
        <div class="fb">
          <label class="fl">Topic<select id="f-topic">${["Question", "Bug", "Idea", "Other"].map((x) => `<option ${draft.topic === x ? "selected" : ""}>${x}</option>`).join("")}</select></label>
          <label class="fl">Message<textarea id="f-msg" rows="5" maxlength="3000" placeholder="What's on your mind?">${esc(draft.msg)}</textarea></label>
          <p class="err" id="f-err" hidden></p>
          <div class="sendrow"><button class="btn" id="f-send" ${draft.fDone ? "hidden" : ""}>Send</button><span class="done" id="f-done" ${draft.fDone ? "" : "hidden"}>✓ Thanks! We'll reply soon.</span></div>
        </div>
      </section>
      <section class="card set">
        <h2>What else should we track?</h2>
        <p class="sub">Tick anything you'd find useful. The most-asked ones get built first. <a href="#settings/tracking">See what we track today</a></p>
        <div class="picks">${WISH.map((w) => `<label class="pick"><input type="checkbox" value="${esc(w)}" ${draft.picks.includes(w) ? "checked" : ""}><span>${esc(w)}</span></label>`).join("")}</div>
        <input type="text" id="w-other" maxlength="200" placeholder="Something else? Tell us" aria-label="Something else to track" value="${esc(draft.other)}">
        <p class="err" id="w-err" hidden></p>
        <div class="sendrow"><button class="btn" id="w-send" ${draft.wDone ? "hidden" : ""}>Send</button><span class="done" id="w-done" ${draft.wDone ? "" : "hidden"}>✓ Thanks, this helps us decide what to build next.</span></div>
      </section>`,
      tracking: `<section class="card set">
        <h2>What we track</h2>
        <p class="sub">On every page you watch, once a day.</p>
        <dl class="tracklist">${TRACKED.map(([k, d]) => `<dt>${k}</dt><dd>${d}</dd>`).join("")}</dl>
        <p class="hint">Missing something? <a href="#settings/feedback">Tell us what else to track</a></p>
      </section>`,
      email: `<section class="card set">
        <h2>Email</h2>
        <p class="sub">Emails go to <b>${esc(user.email)}</b>.</p>
        <div class="opts">
          ${sw("s-alerts", alertsOn, "Change alerts", "One email a day, only on days a page you watch changed.")}
          <p class="warn" id="s-warn" ${alertsOn ? "hidden" : ""}>You won't hear when a competitor changes a page. You can still see changes here in the app.</p>
          ${sw("s-news", newsOn, "Product news & offers", "New features and offers. About once a month at most.")}
        </div>
      </section>`,
      appearance: `<section class="card set">
        <h2>Appearance</h2>
        <p class="sub">Saved in this browser.</p>
        <div class="seg3" role="radiogroup" aria-label="Theme">
          ${[["day", "☀ Day"], ["night", "☾ Night"], ["auto", "Match my computer"]].map(([k, l]) => `<button role="radio" aria-checked="${t === k}" data-theme-pick="${k}">${l}</button>`).join("")}
        </div>
      </section>`,
    };
    body = `<div class="pagehead"><div><h1>Settings</h1></div></div>
      <nav class="stabs" role="tablist" aria-label="Settings">${tabs.map(([k, l]) => `<a role="tab" href="#settings/${k}" aria-selected="${stab === k}" class="${stab === k ? "on" : ""}">${l}</a>`).join("")}</nav>
      ${sections[stab]}`;
  } else if (view === "changes") {
    const f = state.filter || "";
    const list = live.filter((c) => !f || c.watchId === f);
    body = `<div class="pagehead"><div><h1>Changes</h1><p class="sub">Every change we found, newest first. Only the changed parts are shown.</p></div></div>
      <div class="card feed">
        <div class="filters">
          <select id="f-page" aria-label="Filter by page"><option value="">All pages</option>${watches.map((w) => `<option value="${esc(w.id)}" ${f === w.id ? "selected" : ""}>${esc(w.label || host(w.url))}</option>`).join("")}</select>
          <span class="muted">${list.length} change${list.length === 1 ? "" : "s"}</span>
        </div>
        ${list.length ? list.map((c) => oneChange(c, { showPage: true })).join("") : `<p class="empty">${live.length ? "No changes on this page yet." : "No changes yet. Most pages change every few days or weeks, so this fills up over time. We'll email you when something changes."}</p>`}</div>`;
  } else {
    const recent = live.slice(0, 8);
    body = `<div class="pagehead"><div><h1>My pages</h1><p class="sub">${watches.length} of ${MAX} free pages used · each page is checked once a day</p></div>
        <div><form class="add" id="add">
          <input type="url" id="url" placeholder="https://competitor.com/pricing" required ${full ? "disabled" : ""} aria-label="Page address">
          <button class="btn" ${full ? "disabled" : ""}>+ Watch page</button></form>
        <p class="err" id="adderr" hidden></p>${full ? `<p class="hint">You've used all ${MAX} free pages. Remove one to add another.</p>` : ""}</div></div>
      ${policySeen() ? "" : `<div class="pnote" role="status"><span><b>We updated our privacy policy</b> on 26 Dec. It now covers Page Watcher: the pages you add, the changes we find and your email settings.</span>
        <span class="pact"><a href="https://serpsignal.fyi/privacy.html#changes" target="_blank" rel="noopener">Read what changed</a><button class="btn l" id="pok">Got it</button></span></div>`}
      <div class="offer">Founding offer: Pro for <b>$9/mo</b>, locked for life. First 50 only. <a href="#plan" data-offer>See the offer →</a>${newsOn ? "" : `<a class="newslink" href="#settings/email">Get launch news by email</a>`}</div>
      ${watches.length ? pageList(watches, live, state) : `<div class="card"><p class="empty">No pages yet. Paste a competitor's pricing or homepage above to start.</p></div>`}
      ${new Set(recent.map((c) => c.watchId)).size > 1 ? `<div class="card feed recent"><h2>Recent changes on all pages</h2>${recent.map((c) => oneChange(c, { showPage: true })).join("")}</div>` : ""}`;
  }

  $app.className = "in";
  $app.innerHTML = `<div class="wrap">${side}<main>${body}<footer class="foot"><a href="https://serpsignal.fyi/privacy.html">Privacy</a> · <a href="https://serpsignal.fyi/terms.html">Terms</a> · <a href="mailto:hello@serpsignal.fyi">Contact</a></footer></main></div>`;

  // ---- wiring ----
  document.getElementById("signout").onclick = () => openModal(`<h3 id="mt">Sign out?</h3><p>You'll stop seeing your pages here until you sign in again. We'll keep checking them and emailing you.</p>
      <div class="mact"><button class="btn l" data-x>Cancel</button><button class="btn" data-yes>Sign out</button></div>`, (m, close) => {
    m.querySelector("[data-x]").focus();
    m.querySelector("[data-yes]").onclick = () => { close(); act.signOut(); };
  });
  document.querySelectorAll("[data-offer]").forEach((a) => (a.onclick = () => track("pw_see_offer")));
  const pok = document.getElementById("pok");
  if (pok) pok.onclick = async () => {
    pok.disabled = true;
    let ok = true;
    try { if (act.ackPolicy) ok = await act.ackPolicy(POLICY_V); } catch { ok = false; }
    if (ok) { try { localStorage.setItem("ssPolicySeen", String(POLICY_V)); } catch { /* fine */ } }
    else toast("Couldn't save that. We'll ask again next time.");
    act.rerender();
  };
  // ---- settings page ----
  document.querySelectorAll("[data-theme-pick]").forEach((b) => (b.onclick = () => {
    try { localStorage.setItem("ssTheme", b.dataset.themePick); } catch { /* fine */ }
    applyTheme(b.dataset.themePick); act.rerender();
  }));
  const sa = document.getElementById("s-alerts"), sn = document.getElementById("s-news");
  if (sa && sn) {
    const save = async (el) => {
      document.getElementById("s-warn").hidden = sa.checked;
      sa.disabled = sn.disabled = true;
      try {
        await act.setEmail({ emailAlerts: sa.checked, marketingEmails: sn.checked });
        track("pw_email_settings"); toast("Email settings saved");
      } catch (x) {
        console.error("Email settings save failed:", x);
        el.checked = !el.checked; document.getElementById("s-warn").hidden = sa.checked;
        toast("Couldn't save. Please try again.");
      }
      sa.disabled = sn.disabled = false;
    };
    sa.onchange = () => save(sa); sn.onchange = () => save(sn);
  }
  const sendWith = async (btn, errEl, doneEl, payload, onOk) => {
    errEl.hidden = true; btn.disabled = true; const label = btn.textContent; btn.textContent = "Sending…";
    try {
      await act.sendFeedback(payload);
      doneEl.hidden = false; btn.hidden = true; onOk();
    } catch (x) { errEl.hidden = false; errEl.textContent = x.message || "Couldn't send. Please try again."; }
    btn.disabled = false; btn.textContent = label;
  };
  document.querySelectorAll(".pick input").forEach((i) => (i.onchange = () => { draft.picks = [...document.querySelectorAll(".pick input:checked")].map((x) => x.value); draft.wDone = false; }));
  const wo = document.getElementById("w-other"); if (wo) wo.oninput = () => { draft.other = wo.value; draft.wDone = false; };
  const ft = document.getElementById("f-topic"); if (ft) ft.onchange = () => { draft.topic = ft.value; };
  const fm = document.getElementById("f-msg"); if (fm) fm.oninput = () => { draft.msg = fm.value; draft.fDone = false; };
  const ws = document.getElementById("w-send");
  if (ws) ws.onclick = () => {
    const picks = [...document.querySelectorAll(".pick input:checked")].map((i) => i.value);
    const other = document.getElementById("w-other").value.trim();
    if (!picks.length && !other) { const e = document.getElementById("w-err"); e.hidden = false; e.textContent = "Tick something or type an idea first."; return; }
    sendWith(ws, document.getElementById("w-err"), document.getElementById("w-done"), { topic: "Tracking request", picks, message: other }, () => { track("pw_tracking_request"); Object.assign(draft, { picks: [], other: "", wDone: true }); document.getElementById("w-other").value = ""; document.querySelectorAll(".pick input").forEach((i) => (i.checked = false)); });
  };
  const fs = document.getElementById("f-send");
  if (fs) fs.onclick = () => {
    const msg = document.getElementById("f-msg").value.trim();
    if (msg.length < 3) { const e = document.getElementById("f-err"); e.hidden = false; e.textContent = "Please write a message first."; return; }
    sendWith(fs, document.getElementById("f-err"), document.getElementById("f-done"), { topic: document.getElementById("f-topic").value, message: msg }, () => { track("pw_feedback"); Object.assign(draft, { msg: "", topic: "Question", fDone: true }); document.getElementById("f-msg").value = ""; });
  };
  document.querySelectorAll("[data-pf]").forEach((b) => (b.onclick = () => { state.pf = b.dataset.pf; act.rerender(); }));
  const add = document.getElementById("add");
  if (add) add.onsubmit = async (e) => {
    e.preventDefault();
    const $err = document.getElementById("adderr");
    let url = document.getElementById("url").value.trim();
    if (!/^https?:\/\//i.test(url)) url = "https://" + url;
    try { new URL(url); } catch { $err.hidden = false; $err.textContent = "That doesn't look like a web address."; return; }
    if (watches.some((w) => w.url === url)) { $err.hidden = false; $err.textContent = "You're already watching that page."; return; }
    try { await act.add(url); track("pw_add_page"); } catch (x) { $err.hidden = false; $err.textContent = "Couldn't add it: " + x.message; }
  };
  document.querySelectorAll("[data-check]").forEach((b) => (b.onclick = async () => {
    requested[b.dataset.check] = Date.now(); act.rerender();
    track("pw_check_now");
    try { await act.checkNow(b.dataset.check); } catch { /* the daily check still runs */ }
  }));
  document.querySelectorAll("[data-toggle]").forEach((b) => (b.onclick = () => {
    const id = b.dataset.toggle;
    expanded.has(id) ? expanded.delete(id) : expanded.add(id);
    if (expanded.has(id)) track("pw_view_history");
    act.rerender();
  }));
  document.querySelectorAll("[data-menu]").forEach((b) => (b.onclick = (e) => {
    e.stopPropagation(); openMenu = openMenu === b.dataset.menu ? null : b.dataset.menu; act.rerender();
  }));
  document.querySelectorAll("[data-open]").forEach((a) => (a.onclick = () => { track("pw_open_page"); openMenu = null; }));
  document.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => {
    openMenu = null;
    if (confirm("Stop watching this page? It will be removed from your list.")) { act.remove(b.dataset.del); track("pw_remove_page"); }
    else act.rerender();
  }));
  const fp = document.getElementById("f-page");
  if (fp) fp.onchange = () => { state.filter = fp.value; act.rerender(); };
}
document.addEventListener("click", () => { if (openMenu) { openMenu = null; window.dispatchEvent(new Event("pw-rerender")); } });

// ---------- demo mode (for previews: ?demo) ----------
if (new URLSearchParams(location.search).has("demo")) {
  const H = 3600e3, now = Date.now();
  const state = {
    user: { email: "you@example.com" }, settings: { emailAlerts: true },
    watches: [
      { id: "1", url: "https://competitor.com/pricing", lastChecked: now - 2 * H, lastStatus: "ok", changeCount: 3, snapshot: { title: "Pricing - Start free, no card needed", h1: ["Pricing that grows with you"], ctas: ["Start free", "Contact sales"], pricing: ["$12 per seat/month"], schema: ["Product"] } },
      { id: "2", url: "https://another-tool.io/", lastChecked: now - 5 * H, lastStatus: "ok", snapshot: { title: "Another Tool - SEO reporting for agencies" } },
      { id: "3", url: "https://rival.app/features", lastChecked: 0, createdAt: now - 30e3 },
    ],
    changes: [
      { watchId: "1", url: "https://competitor.com/pricing", field: "title", old: "Pricing plans", new: "Pricing - Start free, no card needed", detectedAt: now - 2 * H },
      { watchId: "1", url: "https://competitor.com/pricing", field: "h1", old: "Simple pricing", new: "Pricing that grows with you", detectedAt: now - 2 * H },
      { watchId: "1", url: "https://competitor.com/pricing", field: "ctas", old: "Start trial · Contact sales", new: "Start free · Contact sales · Book a demo", detectedAt: now - 26 * H },
    ],
  };
  const act = { signOut() {}, add() {}, remove() {}, setEmail(v) { Object.assign(state.settings, v); return Promise.resolve(); }, sendFeedback() { return new Promise((r) => setTimeout(r, 400)); }, checkNow() {}, rerender: () => shell(state, act) };
  window.addEventListener("hashchange", act.rerender);
  window.addEventListener("pw-rerender", act.rerender);
  act.rerender();
} else {
  start();
}

// ---------- live mode (Firebase) ----------
async function start() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js"),
    import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js"),
    import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js"),
  ]);
  const app = initializeApp({ apiKey: "AIzaSyAdIqLgk5hO9jTphs_OAxkUEWIIaV79Hzs", authDomain: "serpsignal-78fca.firebaseapp.com", projectId: "serpsignal-78fca" });
  const auth = A.getAuth(app);
  const db = F.getFirestore(app);
  let unsub = [];
  const state = { watches: [], changes: [], settings: {} };

  const signIn = async () => {
    try { await A.signInWithPopup(auth, new A.GoogleAuthProvider()); track("pw_sign_in"); }
    catch (e) { if (e.code !== "auth/popup-closed-by-user") signInScreen(signIn, "Sign-in didn't work: " + e.message); }
  };
  const checkNow = async (watchId) => {
    const token = await auth.currentUser.getIdToken();
    await fetch(CHECK_NOW_URL, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ watchId }) });
  };
  // Feature counts for the admin dashboard, same records as the extension (app "watcher").
  // Never which pages someone watches.
  const today = () => new Date().toISOString().slice(0, 10);
  const userBase = () => {
    const u = auth.currentUser, k = "ssWatcherFirst_" + u.uid, data = { apps: { watcher: true }, lastSeen: F.serverTimestamp(), version: "web" };
    let first = false;
    try { first = !localStorage.getItem(k); } catch { /* fine */ }
    if (first) data.firstSeen = F.serverTimestamp();
    return F.setDoc(F.doc(db, "users", u.uid), data, { merge: true }).then(() => { try { localStorage.setItem(k, "1"); } catch { /* fine */ } });
  };
  const hit = async (name) => {
    const u = auth.currentUser;
    if (!u || !/^[a-z_]{2,30}$/.test(name)) return;
    const d = today();
    await F.setDoc(F.doc(db, "usage", `${u.uid}_${d}_watcher`), { uid: u.uid, app: "watcher", date: d, counts: { [name]: F.increment(1) }, updated: F.serverTimestamp() }, { merge: true });
  };
  const sendFeedback = async (payload) => {
    const token = await auth.currentUser.getIdToken();
    const r = await fetch(FEEDBACK_URL, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    if (!r.ok) { let m = "Couldn't send. Please email support@serpsignal.fyi."; try { m = (await r.json()).error || m; } catch { /* fine */ } throw new Error(m); }
  };
  const act = {
    sendFeedback,
    ackPolicy: async (v) => {
      const u = auth.currentUser;
      await F.setDoc(F.doc(db, "users", u.uid), { policyV: v, email: u.email, apps: { watcher: true }, lastSeen: F.serverTimestamp() }, { merge: true });
      return true;
    },
    signOut: () => A.signOut(auth),
    add: async (url) => {
      const ref = await F.addDoc(F.collection(db, "pw_watches"), { uid: auth.currentUser.uid, url, label: "", active: true, createdAt: F.serverTimestamp() });
      try { await checkNow(ref.id); } catch { /* the hourly run still picks it up */ }
    },
    checkNow,
    remove: (id) => F.deleteDoc(F.doc(db, "pw_watches", id)),
    setEmail: ({ emailAlerts, marketingEmails }) => {
      const doc = { email: auth.currentUser.email, emailAlerts, marketingEmails, createdAt: state.settings.createdAt || F.serverTimestamp() };
      if (marketingEmails !== (state.settings.marketingEmails === true)) doc.marketingAt = F.serverTimestamp();
      else if (state.settings.marketingAt) doc.marketingAt = state.settings.marketingAt;
      return F.setDoc(F.doc(db, "pw_users", auth.currentUser.uid), doc);
    },
    rerender: () => { if (auth.currentUser) shell({ user: auth.currentUser, ...state, filter: state.filter }, { ...act }); },
  };
  // keep the filter choice on the shared state object
  const render = () => { if (auth.currentUser) shell(Object.assign(state, { user: auth.currentUser }), act); };
  act.rerender = render;
  window.addEventListener("hashchange", render);
  window.addEventListener("pw-rerender", render);
  setInterval(() => { if (auth.currentUser && !document.querySelector("input:focus, select:focus, textarea:focus") && !location.hash.startsWith("#settings")) render(); }, 60000);

  A.onAuthStateChanged(auth, async (user) => {
    unsub.forEach((u) => u()); unsub = [];
    if (!user) { usageHit = () => {}; return signInScreen(signIn); }
    usageHit = (n) => { hit(n).catch(() => {}); };
    userBase().catch(() => {});
    usageHit("app_open");
    $app.className = "out";
    $app.innerHTML = `<p class="loading">Loading your pages…</p>`;
    const uref = F.doc(db, "pw_users", user.uid);
    const us = await F.getDoc(uref).catch(() => null);
    if (us && !us.exists()) await F.setDoc(uref, { email: user.email, emailAlerts: true, createdAt: F.serverTimestamp() }).catch(() => {});
    unsub.push(F.onSnapshot(uref, (s) => { state.settings = s.data() || {}; render(); }));
    unsub.push(F.onSnapshot(F.query(F.collection(db, "pw_watches"), F.where("uid", "==", user.uid)), (s) => {
      state.watches = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
      render();
    }, (e) => ($app.innerHTML = `<div class="card"><p class="err">Couldn't load your pages: ${esc(e.message)}</p></div>`)));
    unsub.push(F.onSnapshot(F.query(F.collection(db, "pw_changes"), F.where("uid", "==", user.uid), F.limit(300)), (s) => {
      state.changes = s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => ms(b.detectedAt) - ms(a.detectedAt)).slice(0, 100);
      render();
    }));
  });
}
