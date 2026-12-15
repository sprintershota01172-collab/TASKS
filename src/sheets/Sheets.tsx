import { useUI, closeSheet } from '../ui/uiStore';
import { TaskSheet, NewTaskSheet } from './TaskSheet';
import { ScopeSheet, ProjectSheet } from './ProjectSheets';
import { SettingsSheet } from './SettingsSheet';

export function Sheets() {
  const s = useUI((u) => u.sheet);
  return (
    <>
      <TaskSheet id={s?.kind === 'task' ? s.id : null} onClose={closeSheet} />
      <NewTaskSheet draft={s?.kind === 'new' ? s.draft : null} onClose={closeSheet} />
      <ScopeSheet open={s?.kind === 'scope'} onClose={closeSheet} />
      <ProjectSheet id={s?.kind === 'project' ? s.id : undefined} onClose={closeSheet} />
      <SettingsSheet open={s?.kind === 'settings'} onClose={closeSheet} />
    </>
  );
}
