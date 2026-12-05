"use strict";

// service_worker.js（importScripts）と popup.html（<script>）の両方から読み込む共通処理。

/** 画面の文言（_locales の messages.json）。Chrome の言語設定で日本語・英語が切り替わる */
function t(key, subs) {
  const msg = typeof chrome !== "undefined" && chrome.i18n ? chrome.i18n.getMessage(key, subs) : "";
  return msg || key;
}

const DEFAULT_SETTINGS = {
  lmsUrl: "",       // 例: https://lms.example.ac.jp（Moodle を置いているフォルダまで）
  badgeHours: 24,   // この時間以内に締め切りが来るものをバッジに数える（24 か 72）
  notify24h: true,  // 24 時間前に通知
  notify1h: true    // 1 時間前に通知
};

// Moodle のページの URL から、サイトの入口（Moodle を置いている場所）を取り出すための目印
const MOODLE_PATHS = /\/(my|course|mod|login|user|calendar|admin|blocks|local|grade|message|lib|theme|pluginfile\.php|index\.php)(\/|$|\?)/;

/**
 * 入力された URL を、LMS の入口の URL（https://host[/folder]）にそろえる。
 * 「lms.example.ac.jp」のように https:// を省いても、Moodle の中のページの URL でもよい。
 */
function normalizeLmsUrl(input) {
  let s = String(input || "").trim();
  if (s === "") throw new Error(t("errUrlRequired"));
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = "https://" + s;
  let url;
  try { url = new URL(s); } catch (_) { throw new Error(t("errUrlInvalid")); }
  if (url.protocol !== "https:") throw new Error(t("errHttpsOnly"));
  let path = url.pathname;
  const m = path.match(MOODLE_PATHS);
  if (m) path = path.slice(0, m.index);
  path = path.replace(/\/+$/, "");
  return url.origin + path;
}

/** chrome.permissions に渡すサイトの権限（例: https://lms.example.ac.jp/*） */
function originPermission(lmsUrl) {
  return new URL(lmsUrl).origin + "/*";
}

// Node でのテスト用
if (typeof module !== "undefined") {
  module.exports = { t, DEFAULT_SETTINGS, normalizeLmsUrl, originPermission };
}
