"use strict";

importScripts("shared.js");

// LMS（Moodle）から、ダッシュボードの「タイムライン」と同じ締め切りの一覧を読む。
// ブラウザで LMS にログインしている状態（Cookie）をそのまま使う。パスワードやトークンは扱わない。
// 通信するのは、利用者が登録した LMS だけ。

const REFRESH_MINUTES = 30;
const LOOKBACK_DAYS = 14;   // 期限切れでもまだ出せるものを、何日前まで出すか
const PAGE_SIZE = 50;
const MAX_PAGES = 4;
const FN_EVENTS = "core_calendar_get_action_events_by_timesort";
const NOTIFY_KINDS = [
  { hours: 24, setting: "notify24h" },
  { hours: 1, setting: "notify1h" }
];

// ---- 保存 ----

async function getSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}

async function getCache() {
  const { cache } = await chrome.storage.local.get("cache");
  return cache || { status: "none", events: [], fetchedAt: 0 };
}

async function hasPermission(lmsUrl) {
  try {
    return await chrome.permissions.contains({ origins: [originPermission(lmsUrl)] });
  } catch (_) {
    return false;
  }
}

// ---- LMS から読む ----

/** Moodle が付ける HTML の文字参照（&amp; など）を文字に戻す */
function decodeEntities(s) {
  return String(s || "")
    .replace(/<[^>]*>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .trim();
}

/** LMS の中の URL だけを通す（ほかのサイトへのリンクは LMS のカレンダーにする） */
function safeUrl(url, lmsUrl, timesort) {
  const fallback = `${lmsUrl}/calendar/view.php?view=day&time=${timesort}`;
  try {
    const u = new URL(url, lmsUrl + "/");
    return u.origin === new URL(lmsUrl).origin ? u.href : fallback;
  } catch (_) {
    return fallback;
  }
}

class LoginRequired extends Error {}

// sesskey（Moodle の操作に要る合言葉）は、ログインしている間は同じ。
// 毎回ページを読むと LMS のログインの時間が延びてしまうので、覚えておいて使い回す
// （chrome.storage.session: Chrome を閉じると消える）
async function cachedSesskey(lmsUrl) {
  const { sesskey } = await chrome.storage.session.get("sesskey");
  return sesskey && sesskey.lmsUrl === lmsUrl ? sesskey.value : "";
}

async function rememberSesskey(lmsUrl, value) {
  if (value) await chrome.storage.session.set({ sesskey: { lmsUrl, value } });
  else await chrome.storage.session.remove("sesskey");
}

/** ログインしているページから sesskey を取り出す */
async function getSesskey(lmsUrl) {
  const resp = await fetch(`${lmsUrl}/my/`, { credentials: "include", cache: "no-store" });
  if (/\/login\//.test(new URL(resp.url).pathname)) throw new LoginRequired();
  if (!resp.ok) throw new Error(t("errHttp", [String(resp.status)]));
  const html = await resp.text();
  const m = html.match(/"sesskey":"([A-Za-z0-9]+)"/);
  if (!m) {
    // ログインの画面に飛ばされずに、ログインの入口が出ていることもある
    if (/login\/index\.php/.test(html)) throw new LoginRequired();
    throw new Error(t("errNotMoodle"));
  }
  return m[1];
}

async function callMoodle(lmsUrl, sesskey, methodname, args) {
  // nosessionupdate: 裏で読むだけなので、LMS のログインの時間を延ばさない（学校の設定どおりに切れる）。
  // Moodle 自身も、画面の自動更新ではこの指定を使っている
  const resp = await fetch(`${lmsUrl}/lib/ajax/service.php?sesskey=${encodeURIComponent(sesskey)}&info=${methodname}&nosessionupdate=true`, {
    method: "POST",
    credentials: "include",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify([{ index: 0, methodname, args }])
  });
  if (!resp.ok) throw new Error(t("errHttp", [String(resp.status)]));
  let data;
  try { data = await resp.json(); } catch (_) { throw new Error(t("errNotMoodle")); }
  const res = Array.isArray(data) ? data[0] : data;
  if (!res || res.error) {
    const code = res?.exception?.errorcode || res?.errorcode || "";
    if (/requirelogin|requireslogin|invalidsesskey|sessionexpired/i.test(code)) throw new LoginRequired();
    throw new Error(res?.exception?.message || code || t("errNotMoodle"));
  }
  return res.data;
}

/** 覚えている sesskey で読む。使えなければ（ログインし直した・切れた）ページから取り直して、もう一度だけ試す */
async function callWithSesskey(lmsUrl, methodname, args) {
  let sesskey = await cachedSesskey(lmsUrl);
  if (sesskey) {
    try {
      return await callMoodle(lmsUrl, sesskey, methodname, args);
    } catch (err) {
      if (!(err instanceof LoginRequired)) throw err;
    }
  }
  await rememberSesskey(lmsUrl, "");
  sesskey = await getSesskey(lmsUrl);
  await rememberSesskey(lmsUrl, sesskey);
  return callMoodle(lmsUrl, sesskey, methodname, args);
}

async function fetchEvents(lmsUrl) {
  const from = Math.floor(Date.now() / 1000) - LOOKBACK_DAYS * 86400;
  const raw = [];
  let after = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const args = { timesortfrom: from, limitnum: PAGE_SIZE };
    if (after) args.aftereventid = after;
    const data = await callWithSesskey(lmsUrl, FN_EVENTS, args);
    const events = data?.events || [];
    raw.push(...events);
    if (events.length < PAGE_SIZE || !data.lastid) break;
    after = data.lastid;
  }
  const seen = new Set();
  return raw
    .filter(e => e && e.timesort && !seen.has(e.id) && seen.add(e.id))
    .map(e => ({
      id: e.id,
      name: decodeEntities(e.activityname || e.name),
      course: decodeEntities(e.course?.fullnamedisplay || e.course?.fullname || e.course?.shortname || ""),
      module: e.modulename || "",
      due: e.timesort * 1000,
      url: safeUrl(e.action?.url || e.url, lmsUrl, e.timesort)
    }))
    .sort((a, b) => a.due - b.due);
}

// ---- バッジ ----

async function updateBadge(settings, cache) {
  let text = "";
  let color = "#d93025";
  // ログインが切れていても、前に読んだ一覧で数える（LMS のログインは数時間で切れるのがふつうなので）
  const now = Date.now();
  const limit = now + settings.badgeHours * 3600 * 1000;
  const n = (cache.events || []).filter(e => e.due > now && e.due <= limit).length;
  if (cache.status === "nopermission" || (cache.status === "error" && n === 0)) {
    text = "!";
    color = "#80868b";
  } else if (n > 0) {
    text = n > 99 ? "99+" : String(n);
  }
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
  if (chrome.action.setBadgeTextColor) await chrome.action.setBadgeTextColor({ color: "#ffffff" });
  const stale = cache.status !== "ok";
  const title = n > 0
    ? t(stale ? "badgeTitleCountStale" : "badgeTitleCount", [String(n), String(settings.badgeHours)])
    : cache.status === "login" ? t("badgeTitleLogin") : t("extName");
  await chrome.action.setTitle({ title });
}

// ---- 通知 ----
// 締め切りの 24 時間前・1 時間前に、その時刻のアラームで読み直してから知らせる
// （読み直したときに一覧から消えていれば＝提出済みなら、知らせない）。
// Chrome を閉じていて時刻を過ぎていたときは、次に読んだときに一度だけ知らせる。
// ログインが切れていて読み直せないときは、前に読んだ一覧で知らせる
// （提出済みかは確かめられないが、締め切りを見落とすよりよい。通知にそのことを添える）。

function remainingText(ms) {
  const min = Math.max(1, Math.round(ms / 60000));
  if (min < 60) return t("leftMinutes", [String(min)]);
  const h = Math.floor(min / 60);
  if (h < 48) return t("leftHours", [String(h)]);
  return t("leftDays", [String(Math.floor(h / 24))]);
}

/**
 * silent のとき（設定した直後の 1 回目）は、時刻を過ぎたものを知らせずに「知らせた」ことにする。
 * stale のときは、前に読んだ一覧で知らせていることを通知に添える
 */
async function scheduleAndNotify(settings, events, silent, stale) {
  const now = Date.now();
  const { notified = {} } = await chrome.storage.local.get("notified");
  const kinds = NOTIFY_KINDS.filter(k => settings[k.setting]);

  for (const a of await chrome.alarms.getAll()) {
    if (a.name.startsWith("n|")) await chrome.alarms.clear(a.name);
  }

  const ids = new Set(events.map(e => String(e.id)));
  for (const key of Object.keys(notified)) {
    if (!ids.has(key.split("|")[0])) delete notified[key];
  }

  for (const e of events) {
    if (e.due <= now) continue;
    const passed = kinds.filter(k => e.due - k.hours * 3600 * 1000 <= now);
    const pending = passed.filter(k => !notified[`${e.id}|${k.hours}`]);
    if (pending.length > 0) {
      // 時刻を過ぎたものが複数あっても、知らせるのは 1 回だけ
      if (!silent) await chrome.notifications.create(`ev|${e.id}`, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: t("notifyTitle", [remainingText(e.due - now)]),
        message: e.name,
        contextMessage: stale ? `${e.course} · ${t("notifyStale")}` : e.course,
        priority: 1
      });
      for (const k of passed) notified[`${e.id}|${k.hours}`] = true;
    }
    for (const k of kinds) {
      const at = e.due - k.hours * 3600 * 1000;
      if (at > now) await chrome.alarms.create(`n|${e.id}|${k.hours}`, { when: at });
    }
  }
  await chrome.storage.local.set({ notified });
}

chrome.notifications.onClicked.addListener(async (notificationId) => {
  chrome.notifications.clear(notificationId);
  if (!notificationId.startsWith("ev|")) return;
  const id = notificationId.slice(3);
  const cache = await getCache();
  const ev = cache.events.find(e => String(e.id) === id);
  const settings = await getSettings();
  const url = ev ? ev.url : settings.lmsUrl ? `${settings.lmsUrl}/my/` : "";
  if (url) chrome.tabs.create({ url });
});

// ---- 読み直し ----

let running = null;

/** LMS から読み直して、保存・バッジ・通知をそろえる。同時に何度呼ばれても 1 回だけ読む */
function refresh() {
  if (!running) running = doRefresh().finally(() => { running = null; });
  return running;
}

async function doRefresh() {
  const settings = await getSettings();
  const old = await getCache();
  let cache;
  if (!settings.lmsUrl) {
    cache = { status: "none", events: [], fetchedAt: 0 };
  } else if (!(await hasPermission(settings.lmsUrl))) {
    cache = { ...old, status: "nopermission" };
  } else {
    try {
      const events = await fetchEvents(settings.lmsUrl);
      cache = { status: "ok", events, fetchedAt: Date.now() };
    } catch (err) {
      // 読めなかったときは、前に読んだ一覧を残す（古いことは画面で知らせる）
      cache = err instanceof LoginRequired
        ? { ...old, status: "login" }
        : { ...old, status: "error", error: err.message || String(err) };
    }
  }
  await chrome.storage.local.set({ cache });
  await updateBadge(settings, cache);
  if (cache.status === "ok") {
    // 初めて読めたとき（設定した直後）は、一覧が画面に出ているので通知はしない
    await scheduleAndNotify(settings, cache.events, !old.fetchedAt, false);
  } else if ((cache.status === "login" || cache.status === "error") && cache.fetchedAt) {
    await scheduleAndNotify(settings, cache.events || [], false, true);
  }
  return { settings, cache };
}

/** 定期のアラームが無いときだけ作る（service worker が起きるたびに作り直すと、時刻がずれて鳴らなくなる） */
async function ensureAlarm(name, info) {
  if (!(await chrome.alarms.get(name))) await chrome.alarms.create(name, info);
}

function ensureRefreshAlarm() {
  return ensureAlarm("refresh", { periodInMinutes: REFRESH_MINUTES, delayInMinutes: REFRESH_MINUTES });
}

chrome.runtime.onInstalled.addListener(() => { ensureRefreshAlarm(); refresh(); });
chrome.runtime.onStartup.addListener(() => { ensureRefreshAlarm(); refresh(); });

// LMS のページを開いたら（ログインし直したときなど）、すぐ読み直す。
// 登録した LMS のサイトの権限があるので、そのタブの URL だけは見える（tabs の権限は要らない）
let lastVisitRefresh = 0;
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status !== "complete" || !tab.url) return;
  const settings = await getSettings();
  if (!settings.lmsUrl || !tab.url.startsWith(settings.lmsUrl + "/")) return;
  if (/\/login\//.test(new URL(tab.url).pathname)) return; // ログインの画面では読まない
  const cache = await getCache();
  // 読めているなら、2 分以内には読み直さない
  if (cache.status === "ok" && Date.now() - Math.max(cache.fetchedAt || 0, lastVisitRefresh) < 2 * 60 * 1000) return;
  lastVisitRefresh = Date.now();
  refresh();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "refresh" || alarm.name.startsWith("n|")) {
    await refresh();
  } else if (alarm.name === "badge") {
    await updateBadge(await getSettings(), await getCache());
  }
});

// 時間がたつとバッジに数えるものが変わるので、読み直しの間も 5 分ごとに数え直す（通信はしない）
ensureAlarm("badge", { periodInMinutes: 5 });
ensureRefreshAlarm();

// ---- ポップアップからの依頼 ----

const handlers = {
  async GET_STATE() {
    return { ok: true, settings: await getSettings(), cache: await getCache() };
  },
  async REFRESH() {
    const { settings, cache } = await refresh();
    return { ok: true, settings, cache };
  },
  async SAVE_SETTINGS(message) {
    const current = await getSettings();
    const next = { ...current };
    const p = message.settings || {};
    if ("lmsUrl" in p) next.lmsUrl = normalizeLmsUrl(p.lmsUrl);
    if ("badgeHours" in p) next.badgeHours = [24, 72].includes(Number(p.badgeHours)) ? Number(p.badgeHours) : 24;
    if ("notify24h" in p) next.notify24h = !!p.notify24h;
    if ("notify1h" in p) next.notify1h = !!p.notify1h;
    const changedSite = next.lmsUrl !== current.lmsUrl;
    await chrome.storage.local.set({ settings: next });
    if (changedSite) {
      // 前の LMS の一覧・通知の記録・サイトの権限は消す
      await chrome.storage.local.set({ cache: { status: "none", events: [], fetchedAt: 0 }, notified: {} });
      if (current.lmsUrl && new URL(current.lmsUrl).origin !== new URL(next.lmsUrl).origin) {
        await chrome.permissions.remove({ origins: [originPermission(current.lmsUrl)] }).catch(() => {});
      }
    }
    const { cache } = await refresh();
    return { ok: true, settings: next, cache };
  }
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = message && Object.prototype.hasOwnProperty.call(handlers, message.type) ? handlers[message.type] : null;
  // この拡張機能の画面（ポップアップ）からだけ受け付ける
  const fromExtensionPage = sender.id === chrome.runtime.id && typeof sender.url === "string" && sender.url.startsWith(chrome.runtime.getURL(""));
  if (!handler || !fromExtensionPage) return false;
  handler(message)
    .then(sendResponse)
    .catch(err => sendResponse({ ok: false, error: err.message || String(err) }));
  return true;
});
