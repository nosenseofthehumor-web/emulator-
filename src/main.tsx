import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { consumeBridgeDeepLink } from './utils/deepLink';

// Must run before React reads localStorage.
consumeBridgeDeepLink();

createRoot(document.getElementById('root')!).render(<App />);
