import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Monitor, Moon, Sun } from 'lucide-react';
import { CardPaymentCalculator } from './components/CardPaymentCalculator';
import { Header } from './components/Header';
import { RatesTable } from './components/RatesTable';
import { SourcesFooter } from './components/SourcesFooter';
import type { FxRatesResponse, RatesResponse } from './types/rates';
import {
  getLatestStoredRatesFallback,
  mergeResponseWithLocalHistory,
} from './utils/rateStorage';

type ThemeMode = 'auto' | 'light' | 'dark';

const THEME_STORAGE_KEY = 'takafx-theme-mode';

function getStoredThemeMode(): ThemeMode {
  if (typeof window === 'undefined') return 'auto';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'auto' || saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // ignore storage read errors
  }
  return 'auto';
}

function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export default function App() {
  const [data, setData] = useState<RatesResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [fxData, setFxData] = useState<FxRatesResponse | null>(null);
  const [isFxLoading, setIsFxLoading] = useState<boolean>(true);
  const [fxError, setFxError] = useState<string | null>(null);
  const [themeMode, setThemeMode] = useState<ThemeMode>(getStoredThemeMode);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(getSystemPrefersDark);

  const loadRates = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }
    setError(null);

    try {
      const endpoint = forceRefresh ? '/api/rates?refresh=true' : '/api/rates';
      const response = await fetch(endpoint);
      const payload = (await response.json()) as RatesResponse & { error?: string };

      if (!response.ok) {
        throw new Error(payload.error || `Failed to load exchange rates (${response.status})`);
      }

      const merged = mergeResponseWithLocalHistory(payload);
      setData(merged);
    } catch (err) {
      const fallback = getLatestStoredRatesFallback();
      if (fallback) {
        setData(fallback);
      } else {
        const message =
          err instanceof Error ? err.message : 'Unable to retrieve live USD/BDT rates.';
        setError(message);
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  const loadFxRates = useCallback(async (forceRefresh = false) => {
    if (!forceRefresh) {
      setIsFxLoading(true);
    }
    setFxError(null);

    try {
      const endpoint = forceRefresh ? '/api/fx-rates?refresh=true' : '/api/fx-rates';
      const response = await fetch(endpoint);
      const payload = (await response.json()) as FxRatesResponse & { error?: string };

      if (!response.ok) {
        throw new Error(payload.error || `Failed to load market FX rates (${response.status})`);
      }

      setFxData(payload);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to retrieve live market FX rates.';
      setFxError(message);
    } finally {
      setIsFxLoading(false);
    }
  }, []);

  const handleRefreshAll = useCallback(async () => {
    await Promise.all([loadRates(true), loadFxRates(true)]);
  }, [loadRates, loadFxRates]);

  useEffect(() => {
    loadRates(false);
    loadFxRates(false);
  }, [loadRates, loadFxRates]);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    setSystemPrefersDark(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches);
    };

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', handleChange);
      return () => mediaQuery.removeEventListener('change', handleChange);
    }

    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, []);

  const isDark = themeMode === 'dark' || (themeMode === 'auto' && systemPrefersDark);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.style.colorScheme = isDark ? 'dark' : 'light';
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, themeMode);
    } catch {
      // ignore storage write errors
    }
  }, [isDark, themeMode]);

  const banks = data?.banks ?? [];

  return (
    <div
      id="top"
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-150"
    >
      <Header onRefresh={handleRefreshAll} isRefreshing={isRefreshing} />

      <main className="max-w-[800px] mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() =>
              setThemeMode((prev) =>
                prev === 'auto' ? 'light' : prev === 'light' ? 'dark' : 'auto'
              )
            }
            aria-label={`Theme: ${
              themeMode === 'auto' ? 'Auto' : themeMode === 'light' ? 'Light' : 'Dark'
            }. Click to switch to ${
              themeMode === 'auto' ? 'Light' : themeMode === 'light' ? 'Dark' : 'Auto'
            } mode.`}
            title={`Theme: ${
              themeMode === 'auto' ? 'Auto (System)' : themeMode === 'light' ? 'Light' : 'Dark'
            }`}
            className="p-2.5 min-h-[40px] min-w-[40px] flex items-center justify-center border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-50 rounded-lg transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            {themeMode === 'auto' ? (
              <Monitor className="w-4 h-4" aria-hidden="true" />
            ) : themeMode === 'light' ? (
              <Sun className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        <CardPaymentCalculator
          banks={banks}
          fxData={fxData}
          isBanksLoading={isLoading}
          isFxLoading={isFxLoading}
          fxError={fxError}
          onRetryFx={() => loadFxRates(true)}
        />
      </main>
    </div>
  );
}
