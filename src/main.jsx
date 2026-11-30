import React, { Component } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { showInAppAlert } from './utils/alerts';
import { safeStorage } from './utils/storage';

// Globally intercept window.alert so all browser alerts are displayed via in-app software UI
if (typeof window !== 'undefined') {
  try {
    window.alert = (message) => {
      showInAppAlert(message, 'Notice', 'warning', 'Got it');
    };
  } catch {}

  // Automatically recover once if a stale cached Vercel chunk fails to load after a new deployment
  window.addEventListener('vite:preloadError', () => {
    try {
      const key = 'vite_preload_reloaded';
      if (window.sessionStorage && !window.sessionStorage.getItem(key)) {
        window.sessionStorage.setItem(key, '1');
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  });
}

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('App ErrorBoundary caught an error:', error, errorInfo);
  }

  handleResetAndReload = () => {
    safeStorage.clear();
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.clear();
      }
    } catch {}
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const errorMessage = this.state.error?.message || String(this.state.error || '');
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-900 text-slate-100 p-6">
          <div className="max-w-md w-full bg-slate-800 border border-slate-700 rounded-2xl p-6 shadow-2xl flex flex-col items-center text-center gap-4">
            <div className="w-12 h-12 rounded-full bg-red-500/20 text-red-400 flex items-center justify-center text-xl font-bold">
              ⚠
            </div>
            <h2 className="text-lg font-semibold text-white">Something went wrong</h2>
            <p className="text-xs text-slate-400">
              An unexpected error occurred while loading the application.
            </p>
            {errorMessage && (
              <details className="w-full text-left bg-slate-900/80 border border-slate-700/80 rounded-xl px-3 py-2 text-[11px] text-slate-300">
                <summary className="cursor-pointer text-slate-400 hover:text-slate-200 select-none font-medium">
                  Error details
                </summary>
                <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-rose-300 text-[11px]">
                  {errorMessage}
                </pre>
              </details>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <button
                onClick={() => {
                  this.setState({ hasError: false, error: null });
                  window.location.reload();
                }}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-xl transition-all shadow-md cursor-pointer"
              >
                Reload Application
              </button>
              <button
                onClick={this.handleResetAndReload}
                className="px-4 py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 text-xs font-medium rounded-xl transition-all cursor-pointer"
                title="Clears saved browser state if corrupted data is causing a crash"
              >
                Reset &amp; Reload
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
