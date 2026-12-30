"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { normalizeLmsUrl, originPermission } = require("../shared.js");

test("LMS の入口の URL にそろえる", () => {
  for (const [input, want] of [
    ["lms.example.ac.jp", "https://lms.example.ac.jp"],
    [" https://lms.example.ac.jp/ ", "https://lms.example.ac.jp"],
    ["https://lms.example.ac.jp/my/", "https://lms.example.ac.jp"],
    ["https://example.ac.jp/moodle/course/view.php?id=1", "https://example.ac.jp/moodle"],
  ]) {
    assert.equal(normalizeLmsUrl(input), want);
  }
});

test("空・http・壊れた URL は受け付けない", () => {
  assert.throws(() => normalizeLmsUrl(" "), /errUrlRequired/);
  assert.throws(() => normalizeLmsUrl("http://lms.example.ac.jp"), /errHttpsOnly/);
  assert.throws(() => normalizeLmsUrl("https://"), /errUrlInvalid/);
});

test("サイトの権限はサイト全体にする", () => {
  assert.equal(originPermission("https://example.ac.jp/moodle"), "https://example.ac.jp/*");
});
