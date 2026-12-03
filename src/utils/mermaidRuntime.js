import mermaid from 'mermaid';
import mermaidStandaloneUrl from 'mermaid/dist/mermaid.min.js?url';

let standaloneEngine = null;
let standaloneLoadPromise = null;
let lastInitializedPrimaryTheme = null;
let lastInitializedStandaloneTheme = null;

function withRenderTimeout(promise, timeoutMs, timeoutMessage) {
  let timerId;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timerId));
}

export function getMermaidInitConfig(theme) {
  const isDark = theme === 'github-dark' || theme === 'obsidian';
  return {
    startOnLoad: false,
    theme: isDark ? 'dark' : (theme === 'sepia' ? 'neutral' : 'default'),
    securityLevel: 'loose',
    fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
    themeVariables: isDark ? {
      darkMode: true,
      background: '#0f172a',
      primaryColor: '#3b82f6',
      primaryTextColor: '#f8fafc',
      primaryBorderColor: '#60a5fa',
      lineColor: '#94a3b8',
      secondaryColor: '#6366f1',
      tertiaryColor: '#1e293b'
    } : {
      primaryColor: '#eff6ff',
      primaryTextColor: '#1e293b',
      primaryBorderColor: '#3b82f6',
      lineColor: '#64748b'
    }
  };
}

export function isDynamicModuleLoadError(err) {
  const msg = err?.message || String(err || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Outdated Optimize Dep|Loading chunk|UnknownDiagramError/i.test(msg);
}

function loadClassicScript(srcUrl) {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') {
      reject(new Error('Document unavailable for standalone Mermaid fallback'));
      return;
    }

    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.src = srcUrl;
    script.async = true;

    script.onload = () => {
      if (globalThis.mermaid && typeof globalThis.mermaid.render === 'function') {
        resolve(globalThis.mermaid);
      } else {
        script.remove();
        reject(new Error('Standalone Mermaid script loaded without global mermaid API'));
      }
    };

    script.onerror = () => {
      script.remove();
      reject(new Error(`Failed to load standalone Mermaid bundle (${srcUrl})`));
    };

    document.head.appendChild(script);
  });
}

/**
 * Loads the zero-dynamic-import standalone Mermaid UMD bundle cleanly via classic script tag.
 * Bypasses stale Vite `.vite/deps` chunk hashes or post-deploy chunk 404s.
 */
async function loadStandaloneMermaid() {
  if (standaloneEngine) return standaloneEngine;
  if (typeof globalThis !== 'undefined' && globalThis.mermaid && typeof globalThis.mermaid.render === 'function') {
    standaloneEngine = globalThis.mermaid;
    return standaloneEngine;
  }
  if (standaloneLoadPromise) return standaloneLoadPromise;

  standaloneLoadPromise = (async () => {
    try {
      const engine = await loadClassicScript(mermaidStandaloneUrl);
      standaloneEngine = engine;
      return engine;
    } catch (firstErr) {
      // Retry once bypassing any cached stale dev response
      const sep = mermaidStandaloneUrl.includes('?') ? '&' : '?';
      const cacheBustedUrl = `${mermaidStandaloneUrl}${sep}t=${Date.now()}`;
      try {
        const engine = await loadClassicScript(cacheBustedUrl);
        standaloneEngine = engine;
        return engine;
      } catch {
        throw firstErr;
      }
    } finally {
      if (!standaloneEngine) {
        standaloneLoadPromise = null;
      }
    }
  })();

  return standaloneLoadPromise;
}

function ensureInitialized(engine, theme, isStandalone) {
  const tracker = isStandalone ? lastInitializedStandaloneTheme : lastInitializedPrimaryTheme;
  if (tracker === theme) return;
  engine.initialize(getMermaidInitConfig(theme));
  if (isStandalone) {
    lastInitializedStandaloneTheme = theme;
  } else {
    lastInitializedPrimaryTheme = theme;
  }
}

async function renderCodeWithEngine(engine, uniqueId, formattedCode, rawCode, timeoutMs) {
  try {
    return await withRenderTimeout(
      engine.render(uniqueId, formattedCode),
      timeoutMs,
      'Diagram rendering timed out'
    );
  } catch (formattedErr) {
    try { document.getElementById(`d${uniqueId}`)?.remove(); } catch {}
    // If chunk fetch failed, propagate immediately so caller can hot-swap to standalone engine
    // and still render formatted formulas instead of degrading to rawCode first
    if (isDynamicModuleLoadError(formattedErr)) {
      throw formattedErr;
    }
    if (formattedCode !== rawCode) {
      console.warn('Mermaid formatted formula render failed, falling back to raw syntax:', formattedErr);
      const fallbackId = `${uniqueId}-raw`;
      try {
        return await withRenderTimeout(
          engine.render(fallbackId, rawCode),
          timeoutMs,
          'Diagram fallback rendering timed out'
        );
      } catch (rawErr) {
        try { document.getElementById(`d${fallbackId}`)?.remove(); } catch {}
        throw rawErr;
      }
    }
    throw formattedErr;
  }
}

/**
 * Renders a Mermaid diagram, automatically recovering with the self-contained
 * standalone Mermaid bundle if a dynamic chunk import fails (e.g. stale `.vite/deps` or deploy chunk).
 */
export async function renderMermaidSafe(uniqueId, formattedCode, rawCode, theme, timeoutMs = 12000) {
  if (standaloneEngine) {
    ensureInitialized(standaloneEngine, theme, true);
    return renderCodeWithEngine(standaloneEngine, uniqueId, formattedCode, rawCode, timeoutMs);
  }

  try {
    ensureInitialized(mermaid, theme, false);
    return await renderCodeWithEngine(mermaid, uniqueId, formattedCode, rawCode, timeoutMs);
  } catch (err) {
    if (!isDynamicModuleLoadError(err)) {
      throw err;
    }

    console.warn('Mermaid dynamic chunk failed, switching to standalone Mermaid runtime:', err?.message || err);
    const engine = await loadStandaloneMermaid();
    ensureInitialized(engine, theme, true);
    return renderCodeWithEngine(engine, `${uniqueId}-sa`, formattedCode, rawCode, timeoutMs);
  }
}
