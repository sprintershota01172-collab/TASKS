// 画面の撮影(目視確認用)。使い方: node e2e/shots.cjs http://localhost:4173 outdir [w h]
const { chromium } = require('playwright');
(async () => {
  const [url, out, w = '393', h = '852', theme = 'light'] = process.argv.slice(2);
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1, hasTouch: true, isMobile: +w < 900, colorScheme: theme });
  const p = await ctx.newPage();
  const errs = [];
  p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(url);
  await p.waitForSelector('.app');
  const tabs = ['home', 'tasks', 'gantt', 'calendar', 'analytics'];
  for (const t of tabs) {
    await p.evaluate((t) => { localStorage.setItem('task-app:ui:v1', JSON.stringify({ tab: t })); }, t);
    await p.reload(); await p.waitForSelector('.app'); await p.waitForTimeout(300);
    await p.screenshot({ path: `${out}/${w}x${h}-${t}.png` });
  }
  console.log('errors:', JSON.stringify(errs));
  await b.close();
})();
