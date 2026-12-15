// アイコンは 24 の格子、線幅 1.75、端は丸め。1 セットだけを全画面で使う
import type { SVGProps } from 'react';

const paths: Record<string, string> = {
  home: 'M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z',
  list: 'M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01',
  gantt: 'M4 5.5h8M8 12h9M6 18.5h6M4 3v18',
  calendar: 'M4.5 6.5a1 1 0 0 1 1-1h13a1 1 0 0 1 1 1v12.5a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1zM4.5 10h15M8.5 3.5v4M15.5 3.5v4',
  chart: 'M5 20V12M10 20V6M15 20v-9M20 20V4',
  plus: 'M12 5v14M5 12h14',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20',
  filter: 'M4 6h16M7 12h10M10 18h4',
  sort: 'M7 4v16M4 7l3-3 3 3M17 20V4M14 17l3 3 3-3',
  chevL: 'M14.5 6 8.5 12l6 6',
  chevR: 'M9.5 6l6 6-6 6',
  chevD: 'M6 9.5l6 6 6-6',
  x: 'M6 6l12 12M18 6 6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  more: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13.5l1.4 1.1-2 3.4-1.7-.6a7 7 0 0 1-2 1.2l-.3 1.8h-4l-.3-1.8a7 7 0 0 1-2-1.2l-1.7.6-2-3.4 1.4-1.1a7 7 0 0 1 0-3l-1.4-1.1 2-3.4 1.7.6a7 7 0 0 1 2-1.2L9.8 3.5h4l.3 1.8a7 7 0 0 1 2 1.2l1.7-.6 2 3.4-1.4 1.1a7 7 0 0 1 0 3z',
  folder: 'M3.5 7a1.5 1.5 0 0 1 1.5-1.5h4l2 2h8a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20a7.5 7.5 0 0 1 15 0',
  flag: 'M5.5 21V4.5M5.5 4.5h11l-2 4 2 4h-11',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  diamond: 'M12 3.5 20.5 12 12 20.5 3.5 12z',
  trash: 'M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13M10 10.5v6M14 10.5v6',
  copy: 'M8.5 8.5h10v11h-10zM15.5 8.5V4.5h-11v11h4',
  undo: 'M9 14 4 9l5-5M4 9h10a5.5 5.5 0 0 1 0 11h-3',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  upload: 'M12 16V5M7 9.5l5-5 5 5M5 20h14',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  panel: 'M4 5.5h16v13H4zM9.5 5.5v13',
  today: 'M12 3v18M8 7h8',
  select: 'M5 5h14v14H5zM8.5 12l2.5 2.5L16 9.5',
  collapse: 'M7 9l5-5 5 5M7 15l5 5 5-5',
  expand: 'M7 4l5 5 5-5M7 20l5-5 5 5',
  comment: 'M5 5.5h14v10H10l-4 3.5v-3.5H5z',
  arrowR: 'M5 12h14M13 6l6 6-6 6',
  minus: 'M5 12h14',
  zoomIn: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20M8 10.5h5M10.5 8v5',
  zoomOut: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20M8 10.5h5',
  sub: 'M7 4v9a3 3 0 0 0 3 3h9M15 12l4 4-4 4',
  clock: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 8v4.5l3 1.5',
  alert: 'M12 4 3 19.5h18zM12 10v4M12 17h.01',
  shield: 'M12 3.5 5 6v6c0 4.5 3 7.5 7 8.5 4-1 7-4 7-8.5V6z',
};

export type IconName = keyof typeof paths;

export function Icon({ name, size = 20, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={paths[name]} />
    </svg>
  );
}
