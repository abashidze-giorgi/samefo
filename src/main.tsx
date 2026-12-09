import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { initAppUpdater } from './game/appUpdater.ts';
import './index.css';

// Mount React immediately so UI never blocks on service worker lifecycle
createRoot(document.getElementById('root')!).render(<App />);

// Register prompt-based PWA updater & server build-version monitor in production
initAppUpdater();
