import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { I18nProvider } from './i18n/I18nContext';
import { loadPersistedState } from './state/storage';
import { WorkbenchProvider } from './state/useWorkbenchStore';
import './styles/index.css';

const initialLang = loadPersistedState().lang ?? 'zh';
const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <I18nProvider initialLang={initialLang}>
      <WorkbenchProvider initialLang={initialLang}>
        <App />
      </WorkbenchProvider>
    </I18nProvider>
  </StrictMode>,
);
