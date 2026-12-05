"use strict";

// ---- アイコン（線で描く SVG。24×24） ----

const ICON_PATHS = {
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2"/><path d="M3 12A9 9 0 0 1 18.5 5.8"/><path d="M19 2v4h-4"/><path d="M5 22v-4h4"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  target: '<circle cx="12" cy="12" r="10"/><path d="M22 12h-4"/><path d="M6 12H2"/><path d="M12 6V2"/><path d="M12 22v-4"/>'
};

function icon(name) {
  const span = document.createElement("span");
  // ICON_PATHS は上の固定の文字列だけ（外から来た文字列は入れない）
  span.innerHTML = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ""}</svg>`;
  return span.firstElementChild;
}

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---- 文言とアイコンを入れる ----

const UI_LANG = chrome.i18n.getUILanguage();
document.documentElement.lang = UI_LANG;
for (const e of document.querySelectorAll("[data-i18n]")) e.textContent = t(e.dataset.i18n);
for (const e of document.querySelectorAll("[data-i18n-title]")) {
  e.title = t(e.dataset.i18nTitle);
  e.setAttribute("aria-label", e.title);
}
for (const e of document.querySelectorAll("[data-icon]")) e.replaceWith(icon(e.dataset.icon));

const $ = (id) => document.getElementById(id);
const listView = $("listView"), setupView = $("setupView"), settingsView = $("settingsView");

let state = { settings: { ...DEFAULT_SETTINGS }, cache: { status: "none", events: [], fetchedAt: 0 } };
let updating = false;

function showView(view) {
  for (const v of [listView, setupView, settingsView]) v.hidden = v !== view;
  window.scrollTo(0, 0);
}

let toastTimer = null;
function toast(message) {
  const box = $("toast");
  const text = document.createElement("span");
  text.textContent = message;
  box.replaceChildren(icon("checkCircle"), text);
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 2200);
}

async function send(message) {
  try {
    return (await chrome.runtime.sendMessage(message)) || { ok: false };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function openTab(url) {
  chrome.tabs.create({ url });
  window.close();
}

// ---- 日付と残り時間 ----

const fmtTime = new Intl.DateTimeFormat(UI_LANG, { hour: "2-digit", minute: "2-digit" });
const fmtDate = new Intl.DateTimeFormat(UI_LANG, { month: "numeric", day: "numeric", weekday: "short", hour: "2-digit", minute: "2-digit" });

function dayStart(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function remainingText(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60) return t("leftMinutes", [String(min)]);
  const h = Math.floor(min / 60);
  if (h < 48) return t("leftHours", [String(h)]);
  return t("leftDays", [String(Math.floor(h / 24))]);
}

/** 締め切りを過ぎてからの時間（「2日前」など） */
function agoText(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60) return t("agoMinutes", [String(min)]);
  const h = Math.floor(min / 60);
  if (h < 48) return t("agoHours", [String(h)]);
  return t("agoDays", [String(Math.floor(h / 24))]);
}

/** 期限切れ・今日・明日・7日以内・それ以降に分ける */
function groupOf(due, now) {
  if (due <= now) return "overdue";
  const days = Math.round((dayStart(due) - dayStart(now)) / 86400000);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days <= 7) return "week";
  return "later";
}

const GROUPS = [
  ["overdue", "groupOverdue"],
  ["today", "groupToday"],
  ["tomorrow", "groupTomorrow"],
  ["week", "groupWeek"],
  ["later", "groupLater"]
];

// ---- 一覧 ----

function buildItem(ev, group, now) {
  const left = ev.due - now;
  const urgency = group === "overdue" ? "overdue" : left <= 24 * 3600000 ? "urgent" : left <= 72 * 3600000 ? "soon" : "";
  const item = el("button", "item" + (urgency ? " " + urgency : ""));
  item.type = "button";
  item.title = t("openItem");
  const text = el("div", "item-text");
  text.append(el("div", "item-name", ev.name));
  const when = group === "today" || group === "tomorrow" ? fmtTime.format(ev.due) : fmtDate.format(ev.due);
  text.append(el("div", "item-sub", ev.course ? `${ev.course} · ${when}` : when));
  item.append(el("span", "mark"), text, el("span", "item-left", group === "overdue" ? agoText(-left) : remainingText(left)));
  item.addEventListener("click", () => openTab(ev.url));
  return item;
}

function renderAlert() {
  const box = $("alertBox");
  box.replaceChildren();
  const { status, error } = state.cache;
  let title, body, btnText, action, isError = false;
  if (status === "login") {
    title = t("loginTitle"); body = t("loginBody"); btnText = t("openLogin");
    action = () => openTab(`${state.settings.lmsUrl}/my/`);
  } else if (status === "error") {
    title = t("errorTitle"); body = error || ""; btnText = t("retry"); isError = true;
    action = () => refresh();
  } else if (status === "nopermission") {
    title = t("noPermTitle"); body = state.settings.lmsUrl; btnText = t("grantAccess");
    action = async () => {
      const granted = await chrome.permissions.request({ origins: [originPermission(state.settings.lmsUrl)] }).catch(() => false);
      if (granted) refresh();
    };
  } else {
    return;
  }
  const alert = el("div", "alert" + (isError ? " error" : ""));
  const text = el("div");
  text.append(el("div", "alert-title", title));
  if (body) text.append(el("div", "alert-body", body));
  const btn = el("button", "btn primary", btnText);
  btn.type = "button";
  btn.addEventListener("click", action);
  text.append(btn);
  alert.append(icon(status === "login" ? "lock" : "alert"), text);
  box.append(alert);
}

function renderList() {
  const now = Date.now();
  const { cache } = state;
  const events = cache.events || [];

  $("statusText").textContent = updating ? t("updating")
    : cache.status === "ok" && cache.fetchedAt ? t("updatedAt", [fmtTime.format(cache.fetchedAt)]) : "";
  $("statusText").parentElement.hidden = $("statusText").textContent === "";
  $("refreshBtn").classList.toggle("spin", updating);
  $("refreshBtn").disabled = updating;
  renderAlert();

  // 読めなかったときに前の一覧を出しているなら、いつのものか知らせる
  const stale = cache.status !== "ok" && events.length > 0 && cache.fetchedAt;
  $("staleNote").hidden = !stale;
  if (stale) $("staleNote").textContent = t("staleNote", [fmtDate.format(cache.fetchedAt)]);

  const box = $("events");
  box.replaceChildren();
  const groups = new Map();
  for (const ev of events) {
    const g = groupOf(ev.due, now);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(ev);
  }
  for (const [key, label] of GROUPS) {
    const list = groups.get(key);
    if (!list) continue;
    box.append(el("div", "group-title" + (key === "overdue" ? " overdue" : ""), t(label)));
    const wrap = el("div", "list");
    for (const ev of list) wrap.append(buildItem(ev, key, now));
    box.append(wrap);
  }
  $("emptyState").hidden = !(cache.status === "ok" && events.length === 0);
}

async function refresh() {
  if (updating) return;
  updating = true;
  renderList();
  const resp = await send({ type: "REFRESH" });
  updating = false;
  if (resp.ok) state = { settings: resp.settings, cache: resp.cache };
  renderList();
}

$("refreshBtn").addEventListener("click", refresh);
$("openLmsBtn").addEventListener("click", () => { if (state.settings.lmsUrl) openTab(`${state.settings.lmsUrl}/my/`); });
$("toSettingsBtn").addEventListener("click", showSettings);

// 開いている間も残り時間を数え直す（通信はしない）
setInterval(() => { if (!listView.hidden && !updating) renderList(); }, 30000);

// ---- LMS の登録 ----

const urlInput = $("lmsUrlInput");

function setUrlError(message) {
  $("lmsUrlError").textContent = message || "";
  urlInput.setAttribute("aria-invalid", message ? "true" : "false");
}

function showSetup(isChange) {
  showView(setupView);
  urlInput.value = state.settings.lmsUrl || "";
  setUrlError("");
  $("setupCancelBtn").hidden = !isChange;
  $("backFromSetupBtn").hidden = !isChange;
  $("setupBrand").hidden = !!isChange;
  if (!isChange) {
    // LMS を開いているときにアイコンを押したなら、その URL を最初から入れておく
    currentTabLms().then(url => { if (url && urlInput.value === "") urlInput.value = url; });
  }
  urlInput.focus();
}

/** 今開いているタブが https の Moodle らしいページなら、その LMS の入口の URL（activeTab） */
async function currentTabLms(any) {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || !tab.url || !tab.url.startsWith("https://")) return "";
    const url = new URL(tab.url);
    if (!any && !/\/(my|course|mod|login|calendar|user)\//.test(url.pathname)) return "";
    return normalizeLmsUrl(tab.url);
  } catch (_) {
    return "";
  }
}

$("useCurrentTabBtn").addEventListener("click", async () => {
  const url = await currentTabLms(true);
  if (url) {
    urlInput.value = url;
    setUrlError("");
  } else {
    setUrlError(t("noCurrentTab"));
  }
});

urlInput.addEventListener("input", () => { if (urlInput.getAttribute("aria-invalid") === "true") setUrlError(""); });
urlInput.addEventListener("keydown", (e) => { if (e.key === "Enter") $("setupSaveBtn").click(); });

$("setupSaveBtn").addEventListener("click", async () => {
  let lmsUrl;
  try {
    lmsUrl = normalizeLmsUrl(urlInput.value);
  } catch (err) {
    setUrlError(err.message);
    urlInput.focus();
    return;
  }
  // サイトの権限は、ボタンを押した直後（ユーザーの操作の中）で求める
  const granted = await chrome.permissions.request({ origins: [originPermission(lmsUrl)] }).catch(() => false);
  if (!granted) {
    setUrlError(t("permissionDenied"));
    return;
  }
  $("setupSaveBtn").disabled = true;
  showView(listView);
  updating = true;
  state.cache = { status: "none", events: [], fetchedAt: 0 };
  renderList();
  const resp = await send({ type: "SAVE_SETTINGS", settings: { lmsUrl } });
  $("setupSaveBtn").disabled = false;
  updating = false;
  if (resp.ok) state = { settings: resp.settings, cache: resp.cache };
  renderList();
});

$("setupCancelBtn").addEventListener("click", showSettings);
$("backFromSetupBtn").addEventListener("click", showSettings);

// ---- 設定 ----

function showSettings() {
  showView(settingsView);
  $("siteText").textContent = state.settings.lmsUrl;
  for (const r of document.querySelectorAll('input[name="badgeHours"]')) r.checked = Number(r.value) === state.settings.badgeHours;
  $("notify24h").checked = state.settings.notify24h;
  $("notify1h").checked = state.settings.notify1h;
}

async function saveSettings(partial) {
  const resp = await send({ type: "SAVE_SETTINGS", settings: partial });
  if (resp.ok) {
    state = { settings: resp.settings, cache: resp.cache };
    toast(t("saved"));
  }
}

for (const r of document.querySelectorAll('input[name="badgeHours"]')) {
  r.addEventListener("change", () => { if (r.checked) saveSettings({ badgeHours: Number(r.value) }); });
}
$("notify24h").addEventListener("change", (e) => saveSettings({ notify24h: e.target.checked }));
$("notify1h").addEventListener("change", (e) => saveSettings({ notify1h: e.target.checked }));
$("changeSiteBtn").addEventListener("click", () => showSetup(true));
$("backFromSettingsBtn").addEventListener("click", () => { showView(listView); renderList(); });

// ---- 始め ----

(async () => {
  const resp = await send({ type: "GET_STATE" });
  if (resp.ok) state = { settings: resp.settings, cache: resp.cache };
  if (!state.settings.lmsUrl) {
    showSetup(false);
    return;
  }
  showView(listView);
  renderList();   // 前に読んだ一覧をすぐ出してから、読み直す
  refresh();
})();
