import type { DB, Member, Priority, Project, Status, Task } from './types';
import { addDays, today, toDate } from '../lib/date';
import { uid } from '../lib/id';

export const WORKSPACE_ID = 'ws-local';

export function defaultSettings(): DB['settings'] {
  return { autoSchedule: true, theme: 'auto', ganttDayWidth: 28, ganttShowNames: true, scopeProjectId: null, meId: null, hideSampleNotice: false };
}

export function emptyDB(): DB {
  const now = Date.now();
  const me: Member = { id: uid('m-'), workspaceId: WORKSPACE_ID, name: '自分', color: '#4C6FFF', createdAt: now, updatedAt: now, deletedAt: null, rev: 1 };
  return {
    schema: 1,
    workspaceId: WORKSPACE_ID,
    workspaceName: 'マイワークスペース',
    members: [me],
    projects: [],
    tasks: [],
    categories: ['企画', 'デザイン', '開発', '営業', '管理', '個人'],
    settings: { ...defaultSettings(), meId: me.id },
    savedAt: now,
  };
}

type Spec = {
  k: string;
  title: string;
  s: number;
  d: number;
  st?: Status;
  p?: number;
  pr?: Priority;
  who?: number;
  cat?: string;
  parent?: string;
  dep?: string[];
  ms?: boolean;
  desc?: string;
  /** 完了日のずれ(予定の締切に対して) */
  late?: number;
  /** 当初予定からのずれ(予定と実績の比較用) */
  slip?: number;
};

export function sampleDB(base = today()): DB {
  const db = emptyDB();
  const now = Date.now();
  const ent = () => ({ workspaceId: WORKSPACE_ID, createdAt: now, updatedAt: now, deletedAt: null, rev: 1, sample: true as const });
  const names: [string, string][] = [
    ['佐藤 美咲', '#16936C'],
    ['田中 健', '#D96A2B'],
    ['鈴木 陽菜', '#D9467A'],
    ['高橋 翔', '#8B5CF6'],
  ];
  for (const [name, color] of names) db.members.push({ id: uid('m-'), name, color, ...ent() });
  const M = db.members.map((x) => x.id);
  const D = (n: number) => addDays(base, n);

  const projSpecs: [string, string, number, number, string][] = [
    ['Webサイト リニューアル', '#4C6FFF', -24, 38, 'コーポレートサイトを全面改修し、問い合わせ数を1.5倍にする'],
    ['新商品「LUMA」発売準備', '#16936C', -14, 52, '2月の店頭発売に向けた準備一式'],
    ['2027年春 新卒採用', '#D96A2B', -30, 70, 'エンジニア3名、営業2名の採用'],
    ['社内業務', '#1A8FA8', -70, 30, '定例・レポート・経理などの継続業務'],
    ['個人', '#8B5CF6', -40, 60, ''],
  ];
  const P: Project[] = projSpecs.map(([name, color, s, e, description], i) => ({
    id: uid('p-'), name, color, description, startDate: D(s), endDate: D(e), order: i, archived: false, ...ent(),
  }));
  db.projects = P;

  const specs: Record<number, Spec[]> = {
    0: [
      { k: 'req', title: '要件定義', s: -24, d: -9, cat: '企画' },
      { k: 'r1', parent: 'req', title: '現行サイトのアクセス解析', s: -24, d: -20, st: 'done', who: 1, cat: '企画', late: 0 },
      { k: 'r2', parent: 'req', title: '競合5社のサイト調査', s: -22, d: -18, st: 'done', who: 2, cat: '企画', late: 1 },
      { k: 'r3', parent: 'req', title: '要件定義書の作成とレビュー', s: -17, d: -10, st: 'done', who: 0, pr: 'high', dep: ['r1', 'r2'], cat: '企画', late: 1 },
      { k: 'm1', title: '要件定義 承認', s: -9, d: -9, st: 'done', ms: true, dep: ['r3'], pr: 'high', late: 0 },
      { k: 'des', title: 'デザイン', s: -8, d: 12, cat: 'デザイン' },
      { k: 'd1', parent: 'des', title: 'サイトマップとワイヤーフレーム', s: -8, d: -1, st: 'in_progress', p: 75, who: 3, pr: 'high', dep: ['m1'], cat: 'デザイン', slip: 2, desc: '主要12ページ分。スマホ表示を先に作る。' },
      { k: 'd2', parent: 'des', title: 'トップページ デザインカンプ', s: 0, d: 5, st: 'todo', who: 3, pr: 'high', dep: ['d1'], cat: 'デザイン' },
      { k: 'd3', parent: 'des', title: '下層ページ デザイン(12ページ)', s: 6, d: 12, who: 3, dep: ['d2'], cat: 'デザイン' },
      { k: 'imp', title: '実装', s: 8, d: 30, cat: '開発' },
      { k: 'i1', parent: 'imp', title: 'HTML/CSS コーディング', s: 13, d: 22, who: 4, dep: ['d3'], cat: '開発' },
      { k: 'i2', parent: 'imp', title: 'CMS への組み込み', s: 23, d: 28, who: 4, dep: ['i1'], cat: '開発' },
      { k: 'i3', parent: 'imp', title: '問い合わせフォームの改善', s: 8, d: 14, who: 2, pr: 'medium', cat: '開発' },
      { k: 'i4', parent: 'imp', title: '表示速度の改善(LCP 2.5秒以内)', s: 24, d: 30, who: 4, pr: 'low', cat: '開発' },
      { k: 't1', title: '実機・ブラウザテスト', s: 29, d: 34, who: 2, dep: ['i2'], cat: '開発' },
      { k: 'm2', title: '新サイト公開', s: 36, d: 36, ms: true, dep: ['t1'], pr: 'high' },
    ],
    1: [
      { k: 'a1', title: '市場調査レポートのまとめ', s: -14, d: -8, st: 'done', who: 1, cat: '企画', late: 2 },
      { k: 'a2', title: '価格設定の最終決定', s: -6, d: 2, st: 'in_progress', p: 60, who: 0, pr: 'high', dep: ['a1'], cat: '営業', desc: '原価試算と競合価格を比較して決める。候補は3,980円 / 4,480円。' },
      { k: 'a3', title: 'パッケージデザイン入稿', s: 3, d: 14, who: 3, pr: 'high', dep: ['a2'], cat: 'デザイン' },
      { k: 'a4', title: 'プレスリリース作成', s: 10, d: 20, who: 1, cat: '営業' },
      { k: 'a5', title: '販売店向け説明資料', s: -3, d: 1, st: 'in_progress', p: 40, who: 2, pr: 'medium', cat: '営業' },
      { k: 'm3', title: '販売店向け説明会', s: 24, d: 24, ms: true, dep: ['a4'], pr: 'high' },
      { k: 'a6', title: '初回生産数の確定', s: 15, d: 28, who: 0, dep: ['a2'], cat: '管理' },
      { k: 'm4', title: '発売日', s: 50, d: 50, ms: true, dep: ['m3', 'a6'], pr: 'high' },
    ],
    2: [
      { k: 'h1', title: '求人票の更新', s: -30, d: -24, st: 'done', who: 1, cat: '管理', late: 0 },
      { k: 'h2', title: '会社説明会(オンライン)', s: -18, d: -18, st: 'done', ms: true, who: 0, late: 0 },
      { k: 'h3', title: '書類選考', s: -16, d: 3, st: 'in_progress', p: 55, who: 1, pr: 'high', cat: '管理' },
      { k: 'h4', title: '一次面接(15名)', s: 4, d: 25, who: 0, dep: ['h3'], cat: '管理' },
      { k: 'h5', title: '最終面接', s: 26, d: 45, who: 0, dep: ['h4'], cat: '管理' },
      { k: 'm5', title: '内定通知', s: 50, d: 50, ms: true, dep: ['h5'] },
      { k: 'h6', title: '採用サイトの社員インタビュー', s: -10, d: -3, st: 'on_hold', p: 30, who: 2, pr: 'low', cat: '営業', desc: '撮影日程の調整待ち' },
    ],
    3: [
      { k: 'o1', title: '10月 月次レポート', s: -66, d: -62, st: 'done', who: 0, cat: '管理', late: 0 },
      { k: 'o2', title: '10月 経費精算', s: -63, d: -60, st: 'done', who: 0, cat: '管理', late: 2 },
      { k: 'o3', title: '下期 予算の見直し', s: -55, d: -45, st: 'done', who: 0, pr: 'high', cat: '管理', late: 3 },
      { k: 'o4', title: '情報セキュリティ研修の受講', s: -50, d: -40, st: 'done', who: 0, cat: '管理', late: -2 },
      { k: 'o5', title: '11月 月次レポート', s: -36, d: -32, st: 'done', who: 0, cat: '管理', late: 1 },
      { k: 'o6', title: '11月 経費精算', s: -33, d: -30, st: 'done', who: 0, cat: '管理', late: 0 },
      { k: 'o7', title: '取引先への年末挨拶リスト', s: -12, d: -5, st: 'done', who: 2, cat: '営業', late: 0 },
      { k: 'o8', title: '年末調整の書類提出', s: -10, d: -2, st: 'todo', who: 0, pr: 'high', cat: '管理' },
      { k: 'o9', title: '12月 月次レポート', s: 14, d: 18, who: 0, cat: '管理' },
      { k: 'o10', title: '来期の事業計画ドラフト', s: 0, d: 9, st: 'in_progress', p: 20, who: 0, pr: 'high', cat: '企画' },
      { k: 'o11', title: '週次定例の議事録', s: 0, d: 0, st: 'todo', who: 0, pr: 'medium', cat: '管理' },
    ],
    4: [
      { k: 'x1', title: '健康診断の予約', s: 0, d: 0, who: 0, pr: 'medium', cat: '個人' },
      { k: 'x2', title: '年賀状の準備', s: -2, d: 8, st: 'in_progress', p: 30, who: 0, pr: 'low', cat: '個人' },
      { k: 'x3', title: '引越し業者の見積もり比較', s: 1, d: 6, who: 0, pr: 'medium', cat: '個人', desc: '3社に依頼済み。2/末までに決める。' },
      { k: 'x4', title: '確定申告の書類集め', s: 20, d: 60, who: 0, cat: '個人' },
      { k: 'x5', title: '英語 オンラインレッスン(週3回)', s: -40, d: 45, st: 'in_progress', p: 45, who: 0, pr: 'low', cat: '個人' },
      { k: 'x6', title: '読書:『イシューからはじめよ』', s: -20, d: -11, st: 'done', who: 0, pr: 'low', cat: '個人', late: -1 },
    ],
  };

  const tasks: Task[] = [];
  const keyToId = new Map<string, string>();
  for (const list of Object.values(specs)) for (const sp of list) keyToId.set(sp.k, uid('t-'));
  let order = 0;
  for (const [pi, list] of Object.entries(specs)) {
    const project = P[Number(pi)];
    for (const sp of list) {
      const st: Status = sp.st ?? 'todo';
      const start = D(sp.s), due = D(sp.d);
      const completedAt = st === 'done' ? toDate(addDays(due, sp.late ?? 0)).getTime() - 3 * 3600000 : null;
      tasks.push({
        id: keyToId.get(sp.k)!,
        ...ent(),
        title: sp.title,
        description: sp.desc ?? '',
        notes: '',
        projectId: project.id,
        parentId: sp.parent ? keyToId.get(sp.parent)! : null,
        startDate: start,
        dueDate: due,
        baselineStart: addDays(start, -(sp.slip ?? 0)),
        baselineDue: addDays(due, -(sp.slip ?? 0)),
        assigneeId: sp.who == null ? null : M[sp.who],
        priority: sp.pr ?? 'medium',
        status: st,
        progress: st === 'done' ? 100 : sp.p ?? 0,
        category: sp.cat ?? '',
        dependsOn: (sp.dep || []).map((k) => keyToId.get(k)!),
        milestone: !!sp.ms,
        comments: [],
        order: order++,
        completedAt,
        collapsed: false,
      });
    }
  }
  const a2 = tasks.find((t) => t.title === '価格設定の最終決定');
  if (a2) a2.comments.push(
    { id: uid('c-'), authorId: M[1], text: '競合Bが4,200円で出してきました。4,480円だと少し厳しいかもしれません。', createdAt: now - 26 * 3600000 },
    { id: uid('c-'), authorId: M[0], text: '原価率を見直して、明日の会議で最終決定しましょう。', createdAt: now - 3 * 3600000 },
  );
  db.tasks = tasks;
  db.settings.scopeProjectId = null;
  return db;
}

/**
 * 目印(sample)が付く前の版で保存されたデータに、サンプルの目印を付け直す。
 * サンプルは同じ時刻にまとめて作られるので「サンプルと同じ名前」かつ「その時刻に作られた」ものだけを対象にする。
 */
export function markLegacySample(db: DB): DB {
  const all = [...db.members, ...db.projects, ...db.tasks];
  if (all.some((x) => x.sample)) return db;
  const ref = sampleDB();
  const names = new Set<string>([...ref.members.filter((m) => m.sample).map((m) => 'm:' + m.name), ...ref.projects.map((p) => 'p:' + p.name), ...ref.tasks.map((t) => 't:' + t.title)]);
  const key = (x: { name?: string; title?: string }, k: string) => k + ':' + (x.name ?? x.title ?? '');
  const hits = [...db.members.map((x) => [x, key(x, 'm')] as const), ...db.projects.map((x) => [x, key(x, 'p')] as const), ...db.tasks.map((x) => [x, key(x, 't')] as const)].filter(([, k]) => names.has(k));
  const count = new Map<number, number>();
  for (const [x] of hits) count.set(x.createdAt, (count.get(x.createdAt) ?? 0) + 1);
  let at = -1, best = 0;
  for (const [t, n] of count) if (n > best) { best = n; at = t; }
  if (best < 10) return db;
  const ids = new Set(hits.filter(([x]) => x.createdAt === at).map(([x]) => x.id));
  const mark = <T extends { id: string }>(x: T): T => (ids.has(x.id) ? { ...x, sample: true } : x);
  return { ...db, members: db.members.map(mark), projects: db.projects.map(mark), tasks: db.tasks.map(mark) };
}
