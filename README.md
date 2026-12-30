# 締め切りバッジ for LMS / LMS Deadline Badge

大学の LMS（Moodle）の課題の締め切りを、Chrome のツールバーのバッジと一覧で表示し、締め切り前に通知する拡張機能です。画面は日本語と英語に対応しています（Chrome の言語設定で切り替わります）。

A Chrome extension that shows assignment due dates from your school's LMS (Moodle) as a toolbar badge and a list, and reminds you before they're due. Available in English and Japanese. [English summary below](#english).

- プライバシーポリシー / Privacy policy: https://itofuki.github.io/lms-deadline-badge/privacy-policy.html
- ご質問・不具合の報告 / Questions and bug reports: [Issues](https://github.com/itofuki/lms-deadline-badge/issues)

---

## できること

- **バッジ**: 24時間以内（設定で3日以内にも）に締め切りが来る課題の数を、ツールバーのアイコンに赤い数字で出す。LMS のログインが切れても、前回読んだ一覧で数え続ける（通知も続け、「前回読んだ一覧より」と添える）。LMS を開いてログインし直すと、自動で読み直す
- **一覧**: アイコンを押すと、締め切りの近い順に「期限切れ・今日・明日・7日以内・それ以降」に分けて表示。科目名・締め切りの日時・残り時間（期限切れは何日前か）を出し、押すとその課題のページを開く
- **通知**: 締め切りの24時間前と1時間前に Chrome の通知で知らせる（設定でそれぞれオフにできる）。押すとその課題のページを開く
- 提出した課題は、LMS のタイムラインと同じく一覧から消え、通知もしない
- 30分ごとと、一覧を開いたときに読み直す。読めなかったとき（ログアウト中など）は前の一覧を、いつのものかを添えて出す

## 仕組み

- LMS のダッシュボードの「タイムライン」と同じ Moodle の機能（`core_calendar_get_action_events_by_timesort`）を、ブラウザで LMS にログインしている状態のまま呼び出します。裏での読み込みでは LMS のログインの時間を延ばしません（`nosessionupdate`）。学校の決めた時間どおりにログインが切れます
- 先に LMS のページ（`/my/`）を読み、Moodle の操作に要る `sesskey` を取り出してから呼びます
- 課題以外（アンケートなど）でも、タイムラインに出るものは表示します

## ファイル構成

```
lms_deadline_extension/
├─ manifest.json      — 拡張機能の定義 (Manifest V3)
├─ _locales/          — 画面の文言（ja: 日本語, en: 英語）
├─ shared.js          — 共通処理（文言・LMS の URL の読み取り・初期設定）
├─ service_worker.js  — LMS からの読み込み・バッジ・通知
├─ popup.html / popup.js — 一覧・LMS の登録・設定の画面
├─ icons/             — 拡張機能のアイコン
├─ docs/              — プライバシーポリシー（GitHub Pages で公開。拡張機能のパッケージには入れない）
├─ test/              — テスト（`node --test test/*.test.js`。拡張機能のパッケージには入れない）
└─ README.md
```

## 使い方

1. Chrome で LMS を開いてログインしておく
2. 拡張機能のアイコンを押す。LMS のページを開いた状態なら URL が最初から入る（入っていなければ「今開いているページを使う」か、URL を入力）
3. 「保存して始める」を押し、LMS へのアクセスを「許可」する

開発中の読み込み: `chrome://extensions` →「デベロッパーモード」をオン →「パッケージ化されていない拡張機能を読み込む」でこのフォルダを選ぶ。ファイルを変えたら再読み込み（↻）を押す。

## プライバシーと安全

- 通信するのは、利用者が登録した LMS だけです。開発者のサーバーやその他の外部には一切送りません
- パスワードやトークンは扱いません。ブラウザの LMS へのログイン状態をそのまま使います
- LMS の記録を変える操作（提出・出席など）は一切しません。読むだけです
- 読み込んだ締め切りの一覧と設定は、この端末の `chrome.storage.local` にだけ保存します
- サイトの権限は、登録した LMS の分だけを、登録するときに求めます。LMS を変えると、前の LMS の権限は外します
- LMS のリンクのうち、LMS の外を指すものは開かず、LMS のカレンダーを開きます

## 権限

| 権限 | 使いみち |
|---|---|
| `storage` | 設定と、読み込んだ締め切りの一覧を端末に保存 |
| `alarms` | 30分ごとの読み直しと、締め切り前の通知の時刻 |
| `notifications` | 締め切り前の通知 |
| `activeTab` | 登録の画面で、今開いている LMS のページの URL を入れる |
| ホスト権限（任意: `https://*/*`） | 登録した LMS のサイトだけに、登録するときに求める |

## 既知の制限

- Moodle で動いている LMS だけに対応しています
- 通知は Chrome が開いているときに出ます。Chrome を閉じていた間に時刻を過ぎたものは、次に Chrome を開いて読み直したときに一度だけ知らせます
- 「Moodle」は Moodle Pty Ltd の商標です。この拡張機能は Moodle の公式のものではありません

---

## English

**LMS Deadline Badge** shows assignment due dates from your school's Moodle-based LMS.

- **Badge**: the number of items due within 24 hours (or 3 days) on the toolbar icon. If your LMS sign-in expires, the badge and reminders keep using the last loaded list, and the list updates as soon as you sign in again.
- **List**: grouped into Overdue / Today / Tomorrow / Next 7 days / Later, with course name, due time and time left. Click an item to open it in the LMS.
- **Reminders**: notifications 24 hours and 1 hour before the due time (each can be turned off). Submitted items disappear and aren't reminded.
- **How it works**: it calls the same Moodle function your dashboard timeline uses, with your existing browser sign-in. No password or token is handled.
- **Privacy**: the extension only talks to the LMS you register. Data is stored only in `chrome.storage.local` on your device. It never changes anything in the LMS.
- "Moodle" is a trademark of Moodle Pty Ltd. This extension is not affiliated with Moodle.
