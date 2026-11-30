import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AppErrorBoundary } from './components/AppErrorBoundary.tsx';
import { CurrencyProvider } from './context/CurrencyContext.tsx';
import { LanguageProvider } from './context/LanguageContext.tsx';
import { ThemeProvider } from './context/ThemeContext.tsx';
import { initFrontendMonitoring } from './services/frontendMonitoring.ts';
import './index.css';

// Initialize background frontend error and performance monitoring (Sentry + Web Vitals)
initFrontendMonitoring();

const rootElement = document.getElementById('root');

if (rootElement) {
  createRoot(rootElement).render(
    <AppErrorBoundary>
      <LanguageProvider>
        <ThemeProvider>
          <CurrencyProvider>
            <App />
          </CurrencyProvider>
        </ThemeProvider>
      </LanguageProvider>
    </AppErrorBoundary>
  );

  const clearBootTimer = (
    window as unknown as { __RS365_CLEAR_BOOT_TIMER__?: () => void }
  ).__RS365_CLEAR_BOOT_TIMER__;
  if (typeof clearBootTimer === 'function') {
    clearBootTimer();
  }
} else {
  console.error('[Remote Support 365] No se encontró el contenedor #root en index.html.');
}
