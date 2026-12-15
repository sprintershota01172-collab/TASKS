import { useEffect } from 'react';
import { useUI, setUI, goTab, openNew, type Tab } from './ui/uiStore';
import { useDB, useIndex, saveStore, setSettings } from './data/store';
import { useStore } from './lib/store';
import { Icon, type IconName } from './ui/icons';
import { Dot } from './ui/common';
import { Toast } from './ui/Toast';
import { Dashboard } from './views/Dashboard';
import { TaskList } from './views/TaskList';
import { Gantt } from './views/Gantt';
import { CalendarView } from './views/Calendar';
import { Analytics } from './views/Analytics';
import { Sheets } from './sheets/Sheets';

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'home', label: 'ホーム', icon: 'home' },
  { id: 'tasks', label: 'タスク', icon: 'list' },
  { id: 'gantt', label: 'ガント', icon: 'gantt' },
  { id: 'calendar', label: 'カレンダー', icon: 'calendar' },
  { id: 'analytics', label: '分析', icon: 'chart' },
];

function useTheme() {
  const theme = useDB((d) => d.settings.theme);
  useEffect(() => {
    const el = document.documentElement;
    if (theme === 'auto') el.removeAttribute('data-theme'); else el.setAttribute('data-theme', theme);
    const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#111216' : '#FBFBFC');
  }, [theme]);
}

export function ScopeButton() {
  const ix = useIndex();
  const scope = useDB((d) => d.settings.scopeProjectId);
  const p = scope ? ix.projectById.get(scope) : undefined;
  return (
    <button className="scope-btn" onClick={() => setUI({ sheet: { kind: 'scope' } })} aria-label="プロジェクトを切り替える">
      {p ? <Dot color={p.color} size={10} /> : <span className="scope-all" aria-hidden="true"><i /><i /><i /><i /></span>}
      <span className="scope-name">{p ? p.name : 'すべてのプロジェクト'}</span>
      <Icon name="chevD" size={16} />
    </button>
  );
}

function SaveBadge() {
  const s = useStore(saveStore);
  if (s.state === 'error') return <button className="save-badge is-err" onClick={() => setUI({ sheet: { kind: 'settings' } })}><Icon name="alert" size={14} />保存できません</button>;
  return null;
}

export function App() {
  useTheme();
  const tab = useUI((u) => u.tab);
  const scope = useDB((d) => d.settings.scopeProjectId);
  // 削除されたプロジェクトがスコープに残っていたら全体に戻す
  const ix = useIndex();
  const scopeValid = !scope || ix.projectById.has(scope);

  return (
    <>
      <div id="app" className={`app tab-${tab}`}>
        <aside className="side">
          <div className="side-brand">TASK</div>
          <nav className="side-nav">
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? 'is-on' : ''} onClick={() => goTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
                <Icon name={t.icon} />{t.label}
              </button>
            ))}
          </nav>
          <div className="side-sec">プロジェクト</div>
          <SideProjects />
          <button className="side-foot" onClick={() => setUI({ sheet: { kind: 'settings' } })}><Icon name="settings" />設定とバックアップ</button>
        </aside>
        <header className="top">
          <ScopeButton />
          <div className="top-right">
            <SaveBadge />
            <button className="add-desk" onClick={() => openNew()}><Icon name="plus" size={18} />タスク</button>
            <button className="icon-btn" onClick={() => setUI({ sheet: { kind: 'settings' } })} aria-label="設定とバックアップ"><Icon name="settings" /></button>
          </div>
        </header>
        <main className="main">
          {scopeValid && (
            tab === 'home' ? <Dashboard /> :
            tab === 'tasks' ? <TaskList /> :
            tab === 'gantt' ? <Gantt /> :
            tab === 'calendar' ? <CalendarView /> :
            <Analytics />
          )}
        </main>
        <nav className="tabbar" aria-label="画面">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'is-on' : ''} onClick={() => goTab(t.id)} aria-current={tab === t.id ? 'page' : undefined}>
              <Icon name={t.icon} size={22} />
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        {tab !== 'analytics' && (
          <button className="fab" onClick={() => openNew()} aria-label="タスクを追加"><Icon name="plus" size={24} strokeWidth={2.25} /></button>
        )}
      </div>
      <Sheets />
      <Toast />
      {!scopeValid && <ScopeReset />}
    </>
  );
}

function ScopeReset() {
  useEffect(() => { setSettings({ scopeProjectId: null }); }, []);
  return null;
}

function SideProjects() {
  const ix = useIndex();
  const scope = useDB((d) => d.settings.scopeProjectId);
  const set = (id: string | null) => setSettings({ scopeProjectId: id });
  return (
    <div className="side-projects">
      <button className={!scope ? 'is-on' : ''} onClick={() => set(null)}><span className="scope-all" aria-hidden="true"><i /><i /><i /><i /></span>すべて</button>
      {ix.projects.filter((p) => !p.archived).map((p) => (
        <button key={p.id} className={scope === p.id ? 'is-on' : ''} onClick={() => set(p.id)}><Dot color={p.color} />{p.name}</button>
      ))}
      <button className="side-add" onClick={() => setUI({ sheet: { kind: 'project', id: null } })}><Icon name="plus" size={16} />プロジェクトを追加</button>
    </div>
  );
}
