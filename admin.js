import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getDatabase, ref, onValue, update, push, get, query, limitToLast, serverTimestamp, forceWebSockets } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js";
import { initializeAuth, browserSessionPersistence, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
if (window.top !== window.self) { document.documentElement.textContent = ""; throw new Error("Framing is not allowed"); }

const $ = i => document.getElementById(i), D = 864e5, TRIAL_DAYS = 30, ADMIN_UID = "KFHcitZRtJRpBrOZkPcj4Dq8afu2";
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* ---------- Security-policy diagnostics ----------
   If the browser ever blocks a script, show the exact address here instead of a vague console message. */
const blocked = new Map();
document.addEventListener("securitypolicyviolation", e => {
  const key = e.effectiveDirective + " " + e.blockedURI; if (blocked.has(key)) return; blocked.set(key, e);
  console.warn("[CSP] blocked", e.effectiveDirective, e.blockedURI);
  const d = $("diag"); if (!d) return;
  d.innerHTML = "⚠ The browser blocked: " + [...blocked.values()].slice(0, 4).map(v => `<code>${esc(v.blockedURI || "inline")}</code> <span class="mut">(${esc(v.effectiveDirective)})</span>`).join(" · ") + (blocked.size > 4 ? ` · +${blocked.size - 4} more` : "");
  d.classList.remove("hidden");
});

/* ---------- Firebase ----------
   The page's Content-Security-Policy only allows scripts from our own files and Google's script hosts, so Firebase's
   "long-polling" fallback (which injects <script> tags from *.firebaseio.com) is always blocked. When one WebSocket attempt
   fails Firebase remembers it and keeps falling back, which is what flooded the console with blocked-script errors.
   Forget that flag and use WebSockets only. */
for (const st of ["localStorage", "sessionStorage"]) try { window[st].removeItem("firebase:previous_websocket_failure") } catch (_) { }
forceWebSockets();
const cfg = { apiKey: "AIzaSyAzA0XPVzn7dZYYKbqjoWD4XoH2MEHxq_s", authDomain: "pos-system-b20e2.firebaseapp.com", databaseURL: "https://pos-system-b20e2-default-rtdb.firebaseio.com", projectId: "pos-system-b20e2", appId: "1:709615712934:web:2a06fe3e6aa1630fe69267" };
const app = initializeApp(cfg);
const db = getDatabase(app), auth = initializeAuth(app, { persistence: browserSessionPersistence });

/* ---------- Feature catalogue ----------
   Modules are ON by default; the admin switches them OFF per shop (stored as billing/features/<key> = false and mirrored to shopIndex).
   Every key below is honoured by the shop app (nav tab key, or "online" = Online-store settings + public store). */
const MODS = [
  { g: "Sales", items: [["home", "🏠", "Home", "Dashboard and daily summary"], ["pos", "🛒", "Sale (POS)", "Checkout screen, held sales and discounts"], ["orders", "📊", "Sales / reports", "Sales history and reports"], ["expenses", "💸", "Expenses", "Expenses and recurring costs"]] },
  { g: "Inventory", items: [["products", "📦", "Products", "Catalogue, stock and barcodes"], ["suppliers", "🚚", "Suppliers", "Purchases, supplier debts and returns"]] },
  { g: "People", items: [["customers", "👤", "Customers & debts", "Customer accounts, debts and loyalty"], ["staff", "👥", "Team & roles", "Add team members and set permissions"]] },
  { g: "Growth", items: [["requests", "🔔", "Customer orders", "Inbox for orders from the online store"], ["online", "🌍", "Online store", "Public storefront, banner and sharing link"], ["analytics", "📈", "Analytics", "Charts, profit and month close"]] }
];
const MFLAT = MODS.flatMap(g => g.items), MK = MFLAT.map(m => m[0]), MLABEL = Object.fromEntries(MFLAT.map(m => [m[0], m[2]]));
/* Presets are starting points: they only decide which modules are OFF (add-ons are never touched). Edit freely. */
const PRESETS = {
  full: { label: "Full", hint: "Everything on", off: [] },
  standard: { label: "Standard", hint: "Everything except Suppliers and Analytics", off: ["suppliers", "analytics"] },
  starter: { label: "Starter", hint: "Sales, products, expenses, reports and customers only", off: ["suppliers", "staff", "requests", "online", "analytics"] }
};

let shops = [], off = null, offConn = null, connected = false; const sel = new Set();
const toast = (t, bad) => { const x = $("toast"); x.textContent = t; x.style.background = bad ? "#b91c1c" : "#0f172a"; x.style.display = "block"; clearTimeout(toast.t); toast.t = setTimeout(() => x.style.display = "none", 4200) };
const fmt = v => Number(v) ? new Date(Number(v)).toLocaleDateString() : "—";
const fmtT = v => Number(v) ? new Date(Number(v)).toLocaleString() : "—";
const trialEnd = s => (Number(s.created) || 0) + TRIAL_DAYS * D;
const endDate = s => Math.max(Number(s.paidUntil) || 0, trialEnd(s));
const onTrial = s => !(Number(s.paidUntil) > Date.now()) && trialEnd(s) > Date.now();
function status(s) {
  const n = Date.now(); if (s.suspended === true) return { k: "suspended", t: "Suspended" };
  if (Number(s.paidUntil) > n) { const d = Math.ceil((Number(s.paidUntil) - n) / D); return { k: "active", t: d <= 7 ? `Active · ${d}d left` : "Active", left: d } }
  const te = trialEnd(s); if (te > n) { const d = Math.ceil((te - n) / D); return { k: "trial", t: "Trial · " + d + "d", left: d } }
  return { k: "expired", t: "Expired" }
}
const expiring = st => (st.k === "active" || st.k === "trial") && st.left <= 7;
const team = s => Object.entries(s.staff || {}).map(([id, u]) => ({ id, ...u })).sort((a, b) => (b.active === true) - (a.active === true) || String(a.name).localeCompare(String(b.name)));
const teamHtml = s => { const T = team(s); if (!T.length) return ""; const on = T.filter(u => u.active === true).length;
  return `<details class="tm"${T.length <= 3 ? " open" : ""}><summary>👥 ${T.length} user${T.length === 1 ? "" : "s"}${on < T.length ? ` <span class="mut">(${on} active)</span>` : ""}</summary>${T.map(u => `<div class="tu${u.active === true ? "" : " off"}"><b>${esc(u.name || "—")}</b>${u.jobTitle ? ` <span class="mut">· ${esc(u.jobTitle)}</span>` : ""}<div class="mut">${esc(u.email || "")}${u.created ? " · " + esc(fmt(Date.parse(u.created))) : ""}${u.active === true ? "" : " · disabled"}</div></div>`).join("")}</details>` };
const hiddenMods = s => MK.filter(k => (s.features || {})[k] === false);
const addons = s => Object.keys(s.features || {}).filter(k => !MK.includes(k) && s.features[k] === true);
const custom = s => hiddenMods(s).length > 0 || addons(s).length > 0;
const chips = s => { const h = hiddenMods(s), a = addons(s); if (!h.length && !a.length) return "";
  return `<div class="fchips">${h.slice(0, 3).map(k => `<span class="b off" title="Hidden for this shop">🚫 ${esc(MLABEL[k])}</span>`).join("")}${h.length > 3 ? `<span class="b off" title="${esc(h.slice(3).map(k => MLABEL[k]).join(", "))}">+${h.length - 3} hidden</span>` : ""}${a.map(k => `<span class="b add">＋ ${esc(k)}</span>`).join("")}</div>` };

$("pm").value = localStorage.getItem("pm") || "15"; $("py").value = localStorage.getItem("py") || "150";

/* ---------- Sign in ---------- */
const authMsg = x => { const c = String(x?.code || "");
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(c)) return "Incorrect email or password.";
  if (c === "auth/too-many-requests") return "Too many attempts. Wait a few minutes and try again.";
  if (c === "auth/network-request-failed") return "Network error. Check your connection, VPN or ad-blocker and try again.";
  if (c === "auth/user-disabled") return "This account is disabled.";
  return "Sign-in failed" + (c ? " (" + c.replace("auth/", "") + ")" : "") + ". " + (x?.message || "") };
$("lf").onsubmit = async e => { e.preventDefault(); $("msg").textContent = ""; $("lb").disabled = true; try { await signInWithEmailAndPassword(auth, $("em").value.trim(), $("pw").value) } catch (x) { $("msg").textContent = authMsg(x); console.warn("[sign-in]", x?.code, x?.message) } finally { $("lb").disabled = false } };
$("out").onclick = () => signOut(auth);

const setConn = (on, txt) => { const c = $("conn"); c.dataset.s = on ? "on" : "off"; $("connT").textContent = txt };
onAuthStateChanged(auth, async u => {
  if (off) { off(); off = null } if (offConn) { offConn(); offConn = null } $("login").classList.toggle("hidden", !!u); $("app").classList.add("hidden"); if (!u) return;
  let ok = false; try { ok = u.uid === ADMIN_UID || (await u.getIdTokenResult(true)).claims.admin === true } catch (_) { }
  if (!ok) { await signOut(auth); $("msg").textContent = "This account is not an administrator."; return }
  $("who").textContent = u.email; $("app").classList.remove("hidden"); setConn(false, "Connecting…"); connected = false;
  offConn = onValue(ref(db, ".info/connected"), s => { connected = s.val() === true; setConn(connected, connected ? "Live" : "Offline") });
  setTimeout(() => { if (!connected && auth.currentUser) { setConn(false, "Can't reach Firebase"); toast("Can't open the realtime connection. Check your network, VPN or ad-blocker (WebSockets to *.firebaseio.com must be allowed).", true) } }, 12000);
  off = onValue(ref(db, "shopIndex"), s => { const v = s.val() || {}; shops = Object.entries(v).map(([id, o]) => ({ id, ...o })); for (const id of [...sel]) if (!v[id]) sel.delete(id); draw() }, x => toast(x.message, true))
});

/* ---------- List ---------- */
function view() {
  const q = $("q").value.trim().toLowerCase(), f = $("fs").value;
  return shops.map(s => ({ s, st: status(s) })).filter(x => (f === "all" || (f === "expiring" ? expiring(x.st) : f === "custom" ? custom(x.s) : x.st.k === f)) && (!q || [x.s.name, x.s.email, x.s.phone, ...team(x.s).flatMap(u => [u.name, u.email])].join(" ").toLowerCase().includes(q))).sort((a, b) => $("so").value === "ending" ? (a.st.left ?? Infinity) - (b.st.left ?? Infinity) : $("so").value === "seen" ? (Number(b.s.lastSeen) || 0) - (Number(a.s.lastSeen) || 0) : (Number(b.s.created) || 0) - (Number(a.s.created) || 0))
}
function draw() {
  const pm = Number($("pm").value) || 0, py = Number($("py").value) || 0; localStorage.setItem("pm", pm); localStorage.setItem("py", py);
  const L = shops.map(s => ({ s, st: status(s) })), c = k => L.filter(x => x.st.k === k).length;
  const mrr = L.filter(x => x.st.k === "active").reduce((t, x) => t + (x.s.plan === "yearly" ? py / 12 : x.s.plan === "gift" ? 0 : pm), 0);
  $("stats").innerHTML = [["Shops", shops.length], ["Team users", shops.reduce((t, s) => t + team(s).length, 0)], ["Active (paying)", c("active")], ["On trial", c("trial")], ["Expiring ≤ 7 days", L.filter(x => expiring(x.st)).length], ["Expired", c("expired")], ["Customised", shops.filter(custom).length], ["Est. monthly revenue", mrr.toFixed(2)]].map(([a, b]) => { const k = STAT_FILTER[a]; return `<div class="stat${k ? " go" : ""}"${k ? ` data-f="${k}" role="button" tabindex="0"` : ""}><small>${a}</small><b>${b}</b></div>` }).join("");
  const V = view();
  $("rows").innerHTML = V.map(({ s, st }) => `<tr${sel.has(s.id) ? ' class="sel"' : ""}><td class="cb"><input type="checkbox" data-sel="${esc(s.id)}" ${sel.has(s.id) ? "checked" : ""} aria-label="Select ${esc(s.name || "shop")}"></td><td><b>${esc(s.name || "(no name)")}</b>${custom(s) ? '<span class="b cust">Customised</span>' : ""}<div class="mut">${esc(s.email || "")}${s.phone ? " · " + esc(s.phone) : ""}</div>${s.note ? `<div class="mut" style="font-size:12px">📝 ${esc(s.note)}</div>` : ""}${chips(s)}${teamHtml(s)}</td><td>${fmt(s.created)}</td><td>${fmt(s.lastSeen)}</td><td><span class="b ${st.k}">${esc(st.t)}</span></td>
<td><select data-plan="${esc(s.id)}" style="width:auto"><option value="">—</option>${["monthly", "yearly", "gift"].map(p => `<option ${s.plan === p ? "selected" : ""}>${p}</option>`).join("")}</select></td><td>${endDate(s) ? fmt(endDate(s)) : "—"}${onTrial(s) ? '<div class="mut">trial</div>' : ""}</td>
<td><div class="acts"><button class="grn" data-x="1" data-id="${esc(s.id)}">+1 mo</button><button class="grn" data-x="3" data-id="${esc(s.id)}">+3 mo</button><button class="grn" data-x="12" data-id="${esc(s.id)}">+12 mo</button><button class="lt" data-ft="${esc(s.id)}">⚙ Features</button><button class="${s.suspended === true ? "lt" : "red"}" data-sus="${esc(s.id)}">${s.suspended === true ? "Unsuspend" : "Suspend"}</button>${s.phone ? `<button class="lt" data-wa="${esc(s.id)}" title="WhatsApp renewal message">💬</button>` : ""}<button class="lt" data-cp="${esc(s.id)}" title="Copy shop ID">🆔</button><button class="red" data-rm="${esc(s.id)}" title="Remove from this list">🗑</button></div></td></tr>`).join("") || '<tr><td colspan="8" class="mut">No shops.</td></tr>';
  const all = $("selAll"); all.checked = V.length > 0 && V.every(x => sel.has(x.s.id)); all.indeterminate = !all.checked && V.some(x => sel.has(x.s.id));
  renderBulk()
}
["q", "fs", "so", "pm", "py"].forEach(i => $(i).addEventListener(i === "fs" || i === "so" ? "change" : "input", draw));
/* Stat tiles double as quick filters */
const STAT_FILTER = { "Shops": "all", "Active (paying)": "active", "On trial": "trial", "Expiring ≤ 7 days": "expiring", "Expired": "expired", "Customised": "custom" };
const pickStat = e => { const t = e.target.closest("[data-f]"); if (!t || (e.type === "keydown" && e.key !== "Enter")) return; $("fs").value = t.dataset.f; draw() };
$("stats").addEventListener("click", pickStat); $("stats").addEventListener("keydown", pickStat);

/* ---------- Writes ----------
   Every admin write is also recorded in adminLog (append-only, admin only; see database.rules.json).
   If the rules are not updated yet, the whole update is rejected, so deploy the rules first. */
const go = async (u, act, ids) => {
  try {
    for (const id of [].concat(ids)) u[`adminLog/${push(ref(db, "adminLog")).key}`] = { uid: auth.currentUser.uid, act: String(act).slice(0, 120), shop: String(id || ""), ts: serverTimestamp() };
    await update(ref(db), u); toast("Saved."); return true
  } catch (x) { toast(x.message, true); return false }
};
/* Switching "Online store" off also takes the public page offline right away (needs the updated rules; otherwise the shop's own app does it next time it opens). */
const unpublish = async ids => { try { await update(ref(db), Object.fromEntries(ids.map(id => [`publicMenu/${id}/settings/enabled`, false]))); toast("Saved. Public online store taken offline.") } catch (_) { toast("Saved. The public store will go offline when the owner next opens the app (publish the latest database.rules.json to do it instantly).", true) } };
const extendUpd = (s, n) => { const d = new Date(Math.max(Number(s.paidUntil) || 0, Date.now())); d.setMonth(d.getMonth() + n); const t = +d, u = { [`shops/${s.id}/billing/paidUntil`]: t, [`shopIndex/${s.id}/paidUntil`]: t };
  if (!s.plan) { u[`shops/${s.id}/billing/plan`] = "monthly"; u[`shopIndex/${s.id}/plan`] = "monthly" } return { u, end: d } };
const modUpd = (id, offKeys) => { const u = {}; for (const k of MK) { const v = offKeys.includes(k) ? false : null; u[`shops/${id}/billing/features/${k}`] = v; u[`shopIndex/${id}/features/${k}`] = v } return u };

const closeM = () => $("modal").classList.add("hidden");
const openM = (html, wide) => { $("mbody").className = "md" + (wide ? " wide" : ""); $("mbody").innerHTML = html; $("modal").classList.remove("hidden") };
$("modal").addEventListener("click", e => { if (e.target === $("modal")) closeM() });
addEventListener("keydown", e => { if (e.key === "Escape") closeM() });

/* ---------- Features dialog ---------- */
function openFeatures(s) {
  const f = s.features || {}, extra = addons(s);
  openM(`<h3>⚙ ${esc(s.name || "Shop")}</h3><p class="mut" style="margin:0 0 8px">Choose what this shop can use. Switched-off sections are hidden for the owner and the whole team.</p>
    <div class="presets"><span class="mut">Preset:</span>${Object.entries(PRESETS).map(([k, p]) => `<button type="button" class="lt" data-preset="${k}" title="${esc(p.hint)}">${esc(p.label)}</button>`).join("")}</div>
    ${MODS.map(g => `<div class="fg-h">${esc(g.g)}</div>${g.items.map(([k, ic, l, d]) => `<label class="sw"><input type="checkbox" data-m="${k}" ${f[k] === false ? "" : "checked"}><span class="tg" aria-hidden="true"></span><span class="sw-t"><b>${ic} ${esc(l)}</b><small>${esc(d)}</small></span></label>`).join("")}`).join("")}
    <div id="fsum" class="fsum mut"></div>
    <label>Extra add-ons enabled (keys, comma separated, a-z 0-9 _)</label><input id="fx" value="${esc(extra.join(", "))}" placeholder="e.g. barcode_labels, custom_report">
    <label>Private note (what was customised / what they paid)</label><textarea id="fn" rows="3" maxlength="300">${esc(s.note || "")}</textarea>
    <div class="acts" style="margin-top:14px"><button class="pri" id="fs2">Save</button><button class="lt" id="fc">Cancel</button></div>`);
  const boxes = () => [...document.querySelectorAll("#mbody [data-m]")];
  const sum = () => { const off = boxes().filter(c => !c.checked).map(c => MLABEL[c.dataset.m]); $("fsum").textContent = off.length ? `${MK.length - off.length} of ${MK.length} sections on · hidden: ${off.join(", ")}` : `All ${MK.length} sections on` };
  boxes().forEach(c => c.addEventListener("change", sum)); sum();
  document.querySelectorAll("#mbody [data-preset]").forEach(b => b.onclick = () => { const p = PRESETS[b.dataset.preset]; boxes().forEach(c => c.checked = !p.off.includes(c.dataset.m)); sum() });
  $("fc").onclick = closeM;
  $("fs2").onclick = async () => {
    const want = $("fx").value.split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
    if (want.some(x => !/^[a-z0-9_]{1,30}$/.test(x) || MK.includes(x))) return toast("Add-on keys: a-z, 0-9, _ only.", true);
    const id = s.id, offKeys = boxes().filter(c => !c.checked).map(c => c.dataset.m), u = modUpd(id, offKeys);
    const set = (k, v) => { u[`shops/${id}/billing/features/${k}`] = v; u[`shopIndex/${id}/features/${k}`] = v };
    extra.forEach(k => { if (!want.includes(k)) set(k, null) }); want.forEach(k => set(k, true));
    u[`shopIndex/${id}/note`] = $("fn").value.trim().slice(0, 300) || null;
    const nowOff = offKeys.filter(k => f[k] !== false), nowOn = MK.filter(k => f[k] === false && !offKeys.includes(k));
    const act = "features" + (nowOff.length ? " off:" + nowOff.join(",") : "") + (nowOn.length ? " on:" + nowOn.join(",") : "") + (want.join() !== extra.join() ? " addons:" + want.join(",") : "");
    if (await go(u, act, id)) { closeM(); if (nowOff.includes("online")) await unpublish([id]) }
  }
}

/* ---------- Activity log ---------- */
async function openLog() {
  openM(`<h3>📜 Activity log</h3><p class="mut" style="margin:0 0 8px">Last 300 admin actions (every change made from this panel).</p><input id="lq" placeholder="Filter by shop or action"><div class="tw" style="margin-top:10px;max-height:56vh"><table class="lt-tbl"><thead><tr><th>When</th><th>Shop</th><th>Action</th><th>By</th></tr></thead><tbody id="lrows"><tr><td colspan="4" class="mut">Loading…</td></tr></tbody></table></div><div class="acts" style="margin-top:14px"><button class="lt" id="lr">Refresh</button><button class="lt" id="lc">Close</button></div>`, true);
  let rows = []; const paint = () => { const q = $("lq").value.trim().toLowerCase(), nm = id => (shops.find(s => s.id === id) || {}).name || id.slice(0, 8) + "…";
    const R = rows.filter(r => !q || (nm(r.shop) + " " + r.act).toLowerCase().includes(q));
    $("lrows").innerHTML = R.map(r => `<tr><td>${esc(fmtT(r.ts))}</td><td>${esc(nm(String(r.shop || "")))}</td><td>${esc(r.act)}</td><td class="mut">${r.uid === auth.currentUser?.uid ? "You" : esc(String(r.uid || "").slice(0, 6)) + "…"}</td></tr>`).join("") || '<tr><td colspan="4" class="mut">No entries.</td></tr>' };
  const load = async () => { $("lrows").innerHTML = '<tr><td colspan="4" class="mut">Loading…</td></tr>'; try { const v = (await get(query(ref(db, "adminLog"), limitToLast(300)))).val() || {}; rows = Object.values(v).filter(r => r && typeof r === "object").sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0)); paint() } catch (x) { $("lrows").innerHTML = `<tr><td colspan="4" class="err">${esc(x.message)}</td></tr>` } };
  $("lq").addEventListener("input", paint); $("lr").onclick = load; $("lc").onclick = closeM; load()
}
$("logBtn").onclick = openLog;

/* ---------- Bulk actions ---------- */
$("bulkPreset").innerHTML = '<option value="">Apply preset…</option>' + Object.entries(PRESETS).map(([k, p]) => `<option value="${k}">${esc(p.label)} — ${esc(p.hint)}</option>`).join("");
function renderBulk() { const n = sel.size; $("bulk").classList.toggle("hidden", !n); $("bulkN").textContent = n + " selected" }
$("bulkClear").onclick = () => { sel.clear(); draw() };
$("selAll").onchange = e => { for (const x of view()) e.target.checked ? sel.add(x.s.id) : sel.delete(x.s.id); draw() };
$("bulkApply").onclick = async () => {
  const k = $("bulkPreset").value; if (!k) return toast("Choose a preset first.", true); const p = PRESETS[k], T = shops.filter(s => sel.has(s.id)); if (!T.length) return;
  if (!confirm(`Apply the "${p.label}" preset to ${T.length} shop(s)?\n\nHidden sections: ${p.off.map(x => MLABEL[x]).join(", ") || "none"}\n(Add-ons are not changed.)`)) return;
  const u = {}; T.forEach(s => Object.assign(u, modUpd(s.id, p.off)));
  if (await go(u, "preset: " + k, T.map(s => s.id))) { $("bulkPreset").value = ""; if (p.off.includes("online")) await unpublish(T.filter(s => (s.features || {}).online !== false).map(s => s.id)) }
};
document.querySelectorAll("[data-bx]").forEach(b => b.onclick = async () => {
  const n = Number(b.dataset.bx), T = shops.filter(s => sel.has(s.id)); if (!T.length) return;
  if (!confirm(`Add ${n} month(s) to ${T.length} shop(s)?`)) return;
  const u = {}; T.forEach(s => Object.assign(u, extendUpd(s, n).u)); await go(u, `+${n} month(s) (bulk)`, T.map(s => s.id))
});

/* ---------- Row actions ---------- */
$("rows").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  const id = b.dataset.id || b.dataset.sus || b.dataset.wa || b.dataset.ft || b.dataset.cp || b.dataset.rm, s = shops.find(x => x.id === id); if (!s) return;
  if (b.dataset.ft) openFeatures(s)
  else if (b.dataset.rm) {
    if (!confirm(`Remove "${s.name || id}" from the admin list?\n\nUse this only after deleting the account in Firebase Authentication. The shop's data is not deleted. If the account still exists, it will appear again when the owner signs in, without its plan and paid date in this list.`)) return;
    if (await go({ [`shopIndex/${id}`]: null }, "remove from list: " + (s.name || id), id)) await unpublish([id])
  }
  else if (b.dataset.cp) { try { await navigator.clipboard.writeText(s.id); toast("Shop ID copied.") } catch (_) { prompt("Shop ID", s.id) } }
  else if (b.dataset.x) {
    const n = Number(b.dataset.x), { u, end } = extendUpd(s, n);
    if (!confirm(`Add ${n} month(s) to "${s.name || id}"?\nNew end date: ${end.toLocaleDateString()}`)) return;
    go(u, `+${n} month(s)`, id)
  }
  else if (b.dataset.sus) {
    const v = s.suspended !== true; if (v && !confirm("Suspend " + (s.name || "this shop") + "? It becomes read-only.")) return;
    go({ [`shops/${id}/billing/suspended`]: v, [`shopIndex/${id}/suspended`]: v }, v ? "suspend" : "unsuspend", id)
  }
  else if (b.dataset.wa) {
    const ph = String(s.phone).replace(/\D/g, "").replace(/^00/, ""), end = endDate(s), msg = `مرحباً، ${onTrial(s) ? "الفترة التجريبية لمحل" : "اشتراك محل"} ${s.name} في ShopPOS ${onTrial(s) ? "تنتهي" : end > Date.now() ? "ينتهي" : "انتهى"} بتاريخ ${fmt(end)}. ${onTrial(s) ? "للاشتراك" : "للتجديد"} تواصل معنا.`;
    window.open("https://wa.me/" + ph + "?text=" + encodeURIComponent(msg), "_blank", "noopener")
  }
});
$("rows").addEventListener("change", e => {
  if (e.target.dataset.sel !== undefined) { e.target.checked ? sel.add(e.target.dataset.sel) : sel.delete(e.target.dataset.sel); draw(); return }
  const id = e.target.dataset.plan; if (id === undefined) return; const v = e.target.value;
  if (v) go({ [`shops/${id}/billing/plan`]: v, [`shopIndex/${id}/plan`]: v }, "plan: " + v, id)
});
$("csv").onclick = () => {
  const r = [["Shop", "Email", "Phone", "Joined", "Last seen", "Status", "Plan", "Paid until", "Trial ends", "Hidden sections", "Add-ons", "Team users", "Team members"], ...shops.map(s => [s.name, s.email, s.phone, fmt(s.created), fmt(s.lastSeen), status(s).t, s.plan || "", fmt(s.paidUntil), s.created ? fmt(trialEnd(s)) : "—", hiddenMods(s).map(k => MLABEL[k]).join("; "), addons(s).join("; "), team(s).length, team(s).map(u => u.name + " <" + (u.email || "") + ">" + (u.active === true ? "" : " (disabled)")).join("; ")])],
    c = r.map(a => a.map(v => { let t = String(v ?? ""); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return `"${t.replace(/"/g, '""')}"` }).join(",")).join("\r\n"), a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + c], { type: "text/csv" })); a.download = "shops.csv"; a.click()
};
/* Auto sign-out after 15 minutes without activity */
let seen = Date.now();
["pointerdown", "keydown", "scroll"].forEach(ev => addEventListener(ev, () => seen = Date.now(), { passive: true, capture: true }));
setInterval(() => { if (auth.currentUser && Date.now() - seen > 9e5) signOut(auth) }, 3e4);
