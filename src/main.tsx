import { createRoot } from 'react-dom/client';
import { App } from './App';
import { boot } from './data/store';
import { watchViewport } from './ui/Sheet';
import './styles/app.css';

watchViewport();
boot().then(() => {
  createRoot(document.getElementById('root')!).render(<App />);
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true })).catch(() => {});
}
