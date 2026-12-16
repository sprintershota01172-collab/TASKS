// 実際に操作して動作を確かめる E2E テスト。
// 使い方: npm run build && npx vite preview --port 4173 & ; node e2e/run.cjs http://localhost:4173
const { chromium } = require('playwright');
const assert = require('assert/strict');

const URL = process.argv[2] || 'http://localhost:4173';
const results = [];
let current = null;
async function step(name, fn) {
  // 前の手順でシートが開いたままなら閉じる
  if (current) { for (let i = 0; i < 2 && await current.locator('.sheet-root.is-open').count(); i++) { await current.keyboard.press('Escape'); await sleep(300); } }
  try { await fn(); results.push(['✓', name]); }
  catch (e) { results.push(['✗', name, e.message.split('\n')[0]]); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  const errors = [];

  // ───────── PC(マウス) ─────────
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(String(e)));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(URL);
  await p.waitForSelector('.app');
  current = p;
  const db = async () => { await sleep(450); return p.evaluate(() => JSON.parse(localStorage.getItem('task-app:db:v1'))); };
  const task = async (title) => (await db()).tasks.find((t) => t.title === title && !t.deletedAt);
  const tab = async (label) => { await p.click(`.side-nav button:has-text("${label}")`); await sleep(150); };
  const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

  await step('初回起動でサンプルデータが保存される', async () => {
    const d = await db();
    assert.ok(d.tasks.length > 40, `tasks=${d.tasks.length}`);
    assert.ok(await p.isVisible('text=件が今日の作業'));
  });

  await step('タスクを追加(ボタン → 入力 → Enter)', async () => {
    await p.click('.add-desk');
    await p.fill('.sheet .title-input', '請求書を送る E2E');
    await p.keyboard.press('Enter');
    await sleep(300);
    const t = await task('請求書を送る E2E');
    assert.ok(t, '追加されていない');
  });

  await step('検索で見つかる', async () => {
    await tab('タスク');
    await p.click('.chip:has-text("すべて")');
    await p.fill('.search input', 'E2E');
    await sleep(100);
    assert.equal(await p.locator('.lrow').count(), 1);
  });

  await step('詳細を開いてステータスを完了にする', async () => {
    await p.click('.lrow .trow-main');
    await p.click('.seg-status button:has-text("完了")');
    const t = await task('請求書を送る E2E');
    assert.equal(t.status, 'done');
    assert.equal(t.progress, 100);
    await p.keyboard.press('Escape');
    await sleep(300);
  });

  await step('タスク名の編集が保存される', async () => {
    await p.click('.lrow .trow-main');
    await p.fill('.sheet .title-input', '請求書を送る E2E 改');
    await p.keyboard.press('Enter');
    await p.keyboard.press('Escape');
    assert.ok(await task('請求書を送る E2E 改'));
  });

  await step('行を右へスワイプで未完了に戻す', async () => {
    await sleep(300);
    const b = await p.locator('.lrow .swipe-in').first().boundingBox();
    await p.mouse.move(b.x + 60, b.y + b.height / 2);
    await p.mouse.down();
    for (let i = 1; i <= 10; i++) await p.mouse.move(b.x + 60 + i * 25, b.y + b.height / 2);
    await p.mouse.up();
    const t = await task('請求書を送る E2E 改');
    assert.notEqual(t.status, 'done');
  });

  await step('削除して「元に戻す」で復活', async () => {
    await p.click('.lrow .trow-main');
    await p.click('.sheet-foot button:has-text("削除")');
    assert.equal(await task('請求書を送る E2E 改'), undefined);
    await p.click('.toast-btn');
    assert.ok(await task('請求書を送る E2E 改'));
  });

  await step('一括編集: 2件を選んで優先度を「高」に', async () => {
    await p.fill('.search input', '');
    await p.click('.chip:has-text("未完了")');
    await p.click('.tl-tools .tbtn:has-text("選択")');
    const rows = p.locator('.lrow .selbox');
    await rows.nth(1).click(); await rows.nth(2).click();
    await p.click('.bulk-acts button:has-text("優先度")');
    await p.click('.opt:has-text("高")');
    const d = await db();
    const ids = await p.$$eval('.lrow', (els) => els.slice(1, 3).map((e) => e.dataset.id));
    for (const id of ids) assert.equal(d.tasks.find((t) => t.id === id).priority, 'high');
    await p.click('.tl-tools .tbtn:has-text("完了")');
  });

  await step('ドラッグで並べ替え(手動順)', async () => {
    const before = await p.$$eval('.tl-group:first-of-type .lrow', (els) => els.map((e) => e.dataset.id));
    const g = await p.locator('.tl-group').first().locator('.grip').nth(1).boundingBox();
    const target = await p.locator('.tl-group').first().locator('.lrow').nth(3).boundingBox();
    await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await p.mouse.down();
    for (let i = 1; i <= 8; i++) await p.mouse.move(g.x + g.width / 2, g.y + (target.y + target.height - 4 - g.y) * (i / 8));
    await p.mouse.up();
    await sleep(200);
    const after = await p.$$eval('.tl-group:first-of-type .lrow', (els) => els.map((e) => e.dataset.id));
    assert.notDeepEqual(after, before);
  });

  await step('ガント: バーをドラッグして日程を移動、後続タスクも自動で後ろへ', async () => {
    await tab('ガント');
    await p.click('.seg button:has-text("日")');
    const t = await task('トップページ デザインカンプ');
    const next = await task('下層ページ デザイン(12ページ)');
    const bar = p.locator(`.g-bar[data-id="${t.id}"]`);
    await bar.scrollIntoViewIfNeeded();
    const b = await bar.boundingBox();
    const dayW = (await db()).settings.ganttDayWidth;
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await p.mouse.down();
    for (let i = 1; i <= 6; i++) await p.mouse.move(b.x + b.width / 2 + (dayW * 3 * i) / 6, b.y + b.height / 2);
    await p.mouse.up();
    const t2 = await task('トップページ デザインカンプ');
    assert.equal(t2.startDate, addDays(t.startDate, 3));
    assert.equal(t2.dueDate, addDays(t.dueDate, 3));
    const n2 = await task('下層ページ デザイン(12ページ)');
    assert.ok(n2.startDate > t2.dueDate, `後続 ${n2.startDate} <= ${t2.dueDate}`);
    assert.notEqual(n2.startDate, next.startDate);
  });

  await step('ガント: バーの右端をドラッグして期間を延ばす', async () => {
    const t = await task('問い合わせフォームの改善');
    const bar = p.locator(`.g-bar[data-id="${t.id}"]`);
    await bar.scrollIntoViewIfNeeded();
    const h = await bar.locator('.g-h-r').boundingBox();
    const dayW = (await db()).settings.ganttDayWidth;
    await p.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await p.mouse.down();
    for (let i = 1; i <= 5; i++) await p.mouse.move(h.x + h.width / 2 + (dayW * 2 * i) / 5, h.y + h.height / 2);
    await p.mouse.up();
    const t2 = await task('問い合わせフォームの改善');
    assert.equal(t2.startDate, t.startDate);
    assert.equal(t2.dueDate, addDays(t.dueDate, 2));
  });

  await step('ガント: 選択 → 依存をつなぐ', async () => {
    const a = await task('問い合わせフォームの改善');
    const b = await task('表示速度の改善(LCP 2.5秒以内)');
    await p.keyboard.press('Escape');
    await p.locator(`.g-bar[data-id="${a.id}"]`).click();
    await p.click('.g-ctx button[aria-label="後続タスクをつなぐ"]');
    await p.locator(`.g-bar[data-id="${b.id}"]`).click({ force: true });
    const b2 = await task('表示速度の改善(LCP 2.5秒以内)');
    assert.ok(b2.dependsOn.includes(a.id));
    assert.ok(await p.locator('.dep').count() > 5);
  });

  await step('ガント: 表示単位の切り替え(週・月・四半期)とCtrl+ホイールで拡大', async () => {
    for (const l of ['週', '月', '四半期']) { await p.click(`.g-tools .seg button:has-text("${l}")`); await sleep(80); }
    assert.equal(await p.locator('.g-bot').first().innerText(), 'Q' + (await p.locator('.g-bot').first().innerText()).slice(1));
    const w0 = (await db()).settings.ganttDayWidth;
    const box = await p.locator('.g-scroll').boundingBox();
    await p.mouse.move(box.x + 600, box.y + 200);
    await p.keyboard.down('Control'); await p.mouse.wheel(0, -300); await p.keyboard.up('Control');
    await sleep(500);
    const w1 = (await db()).settings.ganttDayWidth;
    assert.ok(w1 > w0, `${w0} → ${w1}`);
    await p.click('.g-tools .seg button:has-text("日")');
  });

  await step('カレンダー: 予定をドラッグして別の日へ(ガントと連動)', async () => {
    await tab('カレンダー');
    await p.click('.cal-tools .seg button:has-text("週")');
    await p.click('.cal-tools .tbtn:has-text("今日")');
    const t = await task('健康診断の予約');
    const chip = p.locator(`.wchip[aria-label^="「健康診断の予約」"]`);
    const c = await chip.boundingBox();
    const day = t.dueDate;
    const target = p.locator(`.wcol[data-date="${addDays(day, 2)}"]`);
    const tb = await target.boundingBox();
    await p.mouse.move(c.x + 10, c.y + c.height / 2);
    await p.mouse.down();
    for (let i = 1; i <= 8; i++) await p.mouse.move(c.x + 10 + ((tb.x + 20 - c.x - 10) * i) / 8, c.y + c.height / 2);
    await p.mouse.up();
    const t2 = await task('健康診断の予約');
    assert.equal(t2.dueDate, addDays(day, 2));
  });

  await step('カレンダー: 月・日表示', async () => {
    await p.click('.cal-tools .seg button:has-text("月")');
    assert.ok(await p.locator('.mchip').count() > 10);
    await p.click('.cal-tools .seg button:has-text("日")');
    assert.ok(await p.isVisible('.day-add'));
  });

  await step('プロジェクトを切り替える(全画面に反映)', async () => {
    await p.click('.top .scope-btn');
    await p.click('.scope-pick:has-text("新卒採用")');
    await sleep(200);
    assert.match(await p.innerText('.top .scope-name'), /新卒採用/);
    await tab('ガント');
    assert.equal(await p.locator('.g-row.is-group').count(), 0);
    await p.click('.side-projects button:has-text("すべて")');
  });

  await step('プロジェクトを作成', async () => {
    await p.click('.side-add');
    await p.fill('.sheet .title-input', '展示会 出展');
    await p.click('.sheet-foot button:has-text("作成")');
    const d = await db();
    assert.ok(d.projects.find((x) => x.name === '展示会 出展'));
    assert.equal(d.settings.scopeProjectId, d.projects.find((x) => x.name === '展示会 出展').id);
    await p.click('.side-projects button:has-text("すべて")');
  });

  await step('分析画面: 予定と実績・表表示', async () => {
    await tab('分析');
    assert.ok(await p.locator('.col').count() >= 9);
    await p.click('text=表で見る');
    assert.ok(await p.locator('.ana-table tbody tr').count() >= 9);
  });

  await step('バックアップを書き出す(JSON / CSV)', async () => {
    await p.click('.top .icon-btn[aria-label="設定とバックアップ"]');
    const [dl] = await Promise.all([p.waitForEvent('download'), p.click('text=バックアップを書き出す(JSON)')]);
    assert.match(dl.suggestedFilename(), /^TASK-backup-\d{8}\.json$/);
    const [dl2] = await Promise.all([p.waitForEvent('download'), p.click('text=表計算用に書き出す(CSV)')]);
    assert.match(dl2.suggestedFilename(), /\.csv$/);
    await p.keyboard.press('Escape');
  });

  await step('再読み込みしてもデータが残る', async () => {
    const before = (await db()).tasks.filter((t) => !t.deletedAt).length;
    await p.reload(); await p.waitForSelector('.app');
    const after = (await db()).tasks.filter((t) => !t.deletedAt).length;
    assert.equal(after, before);
    assert.ok(await task('請求書を送る E2E 改'));
  });

  await step('IndexedDB にも保存されている', async () => {
    const n = await p.evaluate(() => new Promise((res) => {
      const r = indexedDB.open('task-app', 1);
      r.onsuccess = () => { const g = r.result.transaction('kv').objectStore('kv').get('db'); g.onsuccess = () => res(g.result.tasks.length); };
    }));
    assert.ok(n > 40);
  });

  // ───────── iPhone(タッチ) ─────────
  const m = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const q = await m.newPage();
  q.on('pageerror', (e) => errors.push('mobile: ' + String(e)));
  q.on('console', (x) => { if (x.type() === 'error') errors.push('mobile: ' + x.text()); });
  await q.goto(URL);
  await q.waitForSelector('.app');
  current = q;
  const mdb = async () => { await sleep(450); return q.evaluate(() => JSON.parse(localStorage.getItem('task-app:db:v1'))); };

  await step('iPhone: ホームの数字チップで一覧を切り替え', async () => {
    await q.tap('.chip:has-text("期限超過")');
    const n = Number(await q.locator('.chip.is-on .chip-n').innerText());
    assert.equal(await q.locator('.dash-list .trow').count(), n);
  });

  await step('iPhone: ガントのバーをタップで選択 → 1日後ろへ', async () => {
    await q.tap('.tabbar button:has-text("ガント")');
    await sleep(200);
    const t = (await mdb()).tasks.find((x) => x.title === '書類選考');
    const bar = q.locator(`.g-bar[data-id="${t.id}"]`);
    await bar.scrollIntoViewIfNeeded();
    await bar.tap();
    await q.waitForSelector('.g-ctx');
    await q.tap('.g-ctx button[aria-label="1日後ろへ"]');
    const t2 = (await mdb()).tasks.find((x) => x.id === t.id);
    assert.equal(t2.dueDate, addDays(t.dueDate, 1));
  });

  await step('iPhone: 追加ボタンからタスクを追加', async () => {
    await q.tap('.fab');
    await q.waitForSelector('.sheet-root.is-open');
    await q.fill('.sheet .title-input', 'スマホから追加');
    await q.tap('.sheet .pill:has-text("明日")');
    await q.tap('.sheet-foot button:has-text("追加")');
    const t = (await mdb()).tasks.find((x) => x.title === 'スマホから追加');
    assert.ok(t);
    assert.equal(t.dueDate, addDays(new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10), 1));
  });

  await step('iPhone: ページ全体が縦にスクロールしない', async () => {
    for (const l of ['ホーム', 'タスク', 'ガント', 'カレンダー', '分析']) {
      await q.tap(`.tabbar button:has-text("${l}")`);
      const over = await q.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      assert.ok(over <= 0, `${l}: ${over}px`);
      const wide = await q.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 0, `${l}: 横 ${wide}px`);
    }
  });

  await step('iPhone: サンプルを消す(自分のタスクは残る)', async () => {
    await q.tap('.tabbar button:has-text("ホーム")');
    await q.waitForSelector('.sample-note');
    await q.tap('.sample-note button:has-text("サンプルを消す")');
    await q.waitForSelector('.sample-note', { state: 'detached' });
    const live = (await mdb()).tasks.filter((x) => !x.deletedAt);
    assert.ok(live.some((x) => x.title === 'スマホから追加'), '自分のタスクが消えた');
    assert.ok(live.every((x) => !x.sample), 'サンプルが残っている');
    await q.tap('.toast button:has-text("元に戻す")');
    await q.waitForSelector('.sample-note');
    await q.tap('.sample-note .sn-x');
    await q.waitForSelector('.sample-note', { state: 'detached' });
  });

  await step('コンソールエラーなし', async () => { assert.deepEqual(errors, []); });

  await browser.close();
  for (const r of results) console.log(r.join('  '));
  const failed = results.filter((r) => r[0] === '✗').length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
})();
