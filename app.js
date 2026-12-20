// SerpSignal Page Watcher - the app people use.
// Sign in with Google, add up to 5 competitor pages, see what changed.
const MAX = 5;
const CHECK_NOW_URL = "https://api.serpsignal.fyi/check-now";
const FRESH_MS = 10 * 60 * 1000; // a just-added page shows "checking now" for 10 minutes
const $app = document.getElementById("app");
const $who = document.getElementById("who");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ago = (ms) => {
  if (!ms) return "not checked yet";
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.round(h / 24)} d ago`;
};
const ms = (t) => (t && t.toMillis ? t.toMillis() : t || 0);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const track = (name, p = {}) => { try { gtag("event", name, p); } catch { /* fine */ } };

// ---------- screens ----------
function signInScreen(onSignIn, error) {
  $who.innerHTML = "";
  $app.innerHTML = `
    <h1>Know when a competitor <em>changes a page</em></h1>
    <p class="sub">Add up to 5 competitor pages. We check them every day and show you exactly what changed, before and after.</p>
    <ul class="ticks">
      <li>Titles, meta descriptions, H1 and H2 headings</li>
      <li>Buttons and CTAs, pricing text, schema and word count</li>
      <li>Free while in beta. No card.</li>
    </ul>
    <button class="btn" id="signin">Sign in with Google</button>
    ${error ? `<p class="err">${esc(error)}</p>` : ""}
    <p class="hint">We only store your email (for change alerts) and the pages you add. <a href="https://serpsignal.fyi/privacy.html">Privacy</a></p>`;
  document.getElementById("signin").onclick = onSignIn;
}

function dashboard({ user, watches, changes, settings }, act) {
  $who.innerHTML = `<span>${esc(user.email)}</span><button class="btn light" id="signout">Sign out</button>`;
  document.getElementById("signout").onclick = act.signOut;
  const full = watches.length >= MAX;
  const byId = Object.fromEntries(watches.map((w) => [w.id, w]));

  $app.innerHTML = `
    <div class="grid">
      <div>
        <div class="card">
          <h2>Pages you watch <span class="pill">${watches.length} / ${MAX}</span></h2>
          <form class="add" id="add">
            <input type="url" id="url" placeholder="https://competitor.com/pricing" required ${full ? "disabled" : ""}>
            <button class="btn" ${full ? "disabled" : ""}>Watch</button>
          </form>
          <p class="hint">${full ? "You've reached the 5-page beta limit. Remove one to add another." : "We check a new page straight away, then once a day."}</p>
          <p class="err" id="adderr" hidden></p>
          <div style="margin-top:12px">
            ${watches.length ? watches.map(watchRow).join("") : `<p class="empty">No pages yet. Try a competitor's pricing or homepage.</p>`}
          </div>
        </div>
        <div class="card">
          <h2>Email alerts</h2>
          <label class="switch"><input type="checkbox" id="alerts" ${settings.emailAlerts !== false ? "checked" : ""}> Send me one email a day when something changes</label>
          <p class="hint">Sent to ${esc(user.email)}.</p>
        </div>
      </div>
      <div class="card feed">
        <h2>Changes</h2>
        ${changes.length ? changes.map((c) => changeRow(c, byId[c.watchId])).join("") : `<p class="empty">No changes yet. When a watched page changes, you'll see the before and after here.</p>`}
      </div>
    </div>`;

  document.getElementById("add").onsubmit = async (e) => {
    e.preventDefault();
    const $err = document.getElementById("adderr");
    let url = document.getElementById("url").value.trim();
    if (!/^https?:\/\//i.test(url)) url = "https://" + url;
    try { new URL(url); } catch { $err.hidden = false; $err.textContent = "That doesn't look like a web address."; return; }
    if (watches.some((w) => w.url === url)) { $err.hidden = false; $err.textContent = "You're already watching that page."; return; }
    try { await act.add(url); track("pw_add_page"); } catch (x) { $err.hidden = false; $err.textContent = "Couldn't add it: " + x.message; }
  };
  document.querySelectorAll("[data-del]").forEach((b) => (b.onclick = () => {
    if (confirm("Stop watching this page? Its past changes stay in your feed.")) act.remove(b.dataset.del);
  }));
  document.getElementById("alerts").onchange = (e) => act.setAlerts(e.target.checked);
}

function watchRow(w) {
  const s = w.lastStatus;
  const fresh = !w.lastChecked && Date.now() - (ms(w.createdAt) || Date.now()) < FRESH_MS;
  const pill = !w.lastChecked ? `<span class="pill ${fresh ? "pulse" : ""}">${fresh ? "checking…" : "queued"}</span>`
    : s === "ok" ? `<span class="pill ok">ok</span>` : `<span class="pill bad">${s === "blocked" ? "blocked" : "error"}</span>`;
  const t = w.snapshot?.title;
  return `<div class="watch">
    <div><div class="name">${esc(w.label || host(w.url))}</div><div class="url">${esc(w.url)}</div>
      ${t ? `<div class="snap">Title: ${esc(t)}</div>` : ""}
      ${w.lastError ? `<div class="snap" style="color:var(--red)">${esc(w.lastError)}</div>` : ""}</div>
    <div>${pill}</div>
    <div class="meta">${w.lastChecked ? "Checked " + esc(ago(ms(w.lastChecked))) : fresh ? "Checking now, usually under 2 minutes" : "First check within the hour"}${w.changeCount ? ` · ${w.changeCount} change${w.changeCount > 1 ? "s" : ""} so far` : ""} · <button class="x" data-del="${esc(w.id)}">remove</button></div>
  </div>`;
}

function changeRow(c, w) {
  const d = new Date(ms(c.detectedAt));
  return `<div class="change">
    <div class="head"><span>${esc(host(c.url))}${c.label ? " · " + esc(c.label) : ""}</span><span>${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span></div>
    <div class="field">${esc(fieldName(c.field))}</div>
    ${c.old ? `<div class="old">${esc(c.old)}</div>` : `<div class="old" style="text-decoration:none;opacity:.7">(empty)</div>`}
    ${c.new ? `<div class="new">${esc(c.new)}</div>` : `<div class="new" style="opacity:.7">(removed)</div>`}
  </div>`;
}
const FIELD_NAMES = { title: "Title", description: "Meta description", canonical: "Canonical", robots: "Robots", h1: "H1", h2: "H2 headings", ctas: "Buttons / CTAs", pricing: "Pricing text", schema: "Schema types", words: "Word count" };
const fieldName = (f) => FIELD_NAMES[f] || f;

// ---------- demo mode (for previews: ?demo) ----------
if (new URLSearchParams(location.search).has("demo")) {
  const H = 3600e3, now = Date.now();
  const state = {
    user: { email: "you@example.com" },
    settings: { emailAlerts: true },
    watches: [
      { id: "1", url: "https://competitor.com/pricing", lastChecked: now - 2 * H, lastStatus: "ok", changeCount: 3, snapshot: { title: "Pricing - Start free, no card needed" } },
      { id: "2", url: "https://another-tool.io/", lastChecked: now - 5 * H, lastStatus: "ok", snapshot: { title: "Another Tool - SEO reporting for agencies" } },
      { id: "3", url: "https://rival.app/features", lastChecked: 0, createdAt: now - 30e3 },
    ],
    changes: [
      { watchId: "1", url: "https://competitor.com/pricing", field: "title", old: "Pricing plans", new: "Pricing - Start free, no card needed", detectedAt: now - 2 * H },
      { watchId: "1", url: "https://competitor.com/pricing", field: "h1", old: "Simple pricing", new: "Pricing that grows with you", detectedAt: now - 2 * H },
      { watchId: "1", url: "https://competitor.com/pricing", field: "ctas", old: "Start trial · Contact sales", new: "Start free · Contact sales · Book a demo", detectedAt: now - 26 * H },
    ],
  };
  dashboard(state, { signOut() {}, add() {}, remove() {}, setAlerts() {} });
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
  const act = {
    signOut: () => A.signOut(auth),
    add: async (url) => {
      const ref = await F.addDoc(F.collection(db, "pw_watches"), { uid: auth.currentUser.uid, url, label: "", active: true, createdAt: F.serverTimestamp() });
      // ask for an immediate check; if this fails, the hourly run still picks it up
      try {
        const token = await auth.currentUser.getIdToken();
        await fetch(CHECK_NOW_URL, { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ watchId: ref.id }) });
      } catch { /* fine */ }
    },
    remove: (id) => F.deleteDoc(F.doc(db, "pw_watches", id)),
    setAlerts: (on) => F.setDoc(F.doc(db, "pw_users", auth.currentUser.uid), { email: auth.currentUser.email, emailAlerts: on, createdAt: state.settings.createdAt || F.serverTimestamp() }),
  };
  const render = () => dashboard({ user: auth.currentUser, ...state }, act);
  setInterval(() => { if (auth.currentUser && !document.querySelector("input:focus")) render(); }, 60000);

  A.onAuthStateChanged(auth, async (user) => {
    unsub.forEach((u) => u()); unsub = [];
    if (!user) return signInScreen(signIn);
    $app.innerHTML = `<p class="loading">Loading your pages…</p>`;
    // make sure the alerts record exists (default: on)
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
