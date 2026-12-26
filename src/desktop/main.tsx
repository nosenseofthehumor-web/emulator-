import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import './desktop.css';
import { DesktopBrowser } from './DesktopBrowser';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <StrictMode>
      <DesktopBrowser />
    </StrictMode>
  );
}
