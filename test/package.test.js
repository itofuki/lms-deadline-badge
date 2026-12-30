"use strict";
// 拡張機能のファイルがそろっているかを確かめる（node --test）

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const messages = (lang) => JSON.parse(read(`_locales/${lang}/messages.json`));
const pages = fs.readdirSync(ROOT).filter((f) => f.endsWith(".html"));
const scripts = fs.readdirSync(ROOT).filter((f) => f.endsWith(".js"));
const ja = messages("ja");
const en = messages("en");

test("日本語と英語の文言の項目がそろっている", () => {
  assert.deepEqual(Object.keys(ja).sort(), Object.keys(en).sort());
  for (const [lang, all] of Object.entries({ ja, en })) {
    for (const [key, value] of Object.entries(all)) {
      assert.ok(value.message?.trim(), `${lang} の ${key} が空`);
    }
  }
  for (const key of Object.keys(ja)) {
    const names = (m) => Object.keys(m[key].placeholders ?? {}).sort();
    assert.deepEqual(names(ja), names(en), `${key} の差し込みが違う`);
  }
});

test("画面とコードで使う文言が辞書にある", () => {
  const used = new Set();
  const collect = (text, pattern) => {
    for (const m of text.matchAll(pattern)) used.add(m[1]);
  };
  for (const page of pages) collect(read(page), /data-i18n(?:-[a-z-]+)?="([^"]+)"/g);
  for (const script of scripts) collect(read(script), /(?<![\w.$])t\("([^"]+)"/g);
  collect(read("manifest.json"), /__MSG_(\w+)__/g);
  assert.ok(used.size > 0);
  assert.deepEqual([...used].filter((key) => !(key in ja)), []);
});

test("manifest と画面が指すファイルがある", () => {
  const manifest = JSON.parse(read("manifest.json"));
  const files = [
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    manifest.action.default_popup,
    manifest.background.service_worker,
    ...(manifest.options_ui ? [manifest.options_ui.page] : []),
  ];
  for (const page of pages) {
    for (const m of read(page).matchAll(/<(?:script|img|link)[^>]*\s(?:src|href)="([^"#:]+)"/g)) files.push(m[1]);
  }
  assert.deepEqual(files.filter((f) => !fs.existsSync(path.join(ROOT, f))), []);
});
