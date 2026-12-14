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

  const formattedUpdatedTime = data?.fetchedAt
    ? new Date(data.fetchedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;

  const banks = data?.banks ?? [];

  return (
    <div
      id="top"
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-150"
    >
      <Header onRefresh={handleRefreshAll} isRefreshing={isRefreshing} />

      <main className="max-w-[1040px] mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
        <section className="flex items-end justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
              USD Card Settlement & Cash Rates
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              <span>1 USD in BDT (৳)</span>
              <span aria-hidden="true">·</span>
              <span>City Bank</span>
              <span aria-hidden="true">·</span>
              <span>Eastern Bank</span>
              <span aria-hidden="true">·</span>
              <span>UCB Bank</span>
              <span aria-hidden="true">·</span>
              <span>BRAC Bank</span>
              <span aria-hidden="true">·</span>
              <span>MTB Bank</span>
              <span aria-hidden="true">·</span>
              <span>Prime Bank</span>
              {formattedUpdatedTime && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">Checked {formattedUpdatedTime}</span>
                </>
              )}
            </div>
          </div>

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
        </section>

        {error && (
          <div
            role="alert"
            className="border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3 text-sm text-red-800 dark:text-red-200">
              <AlertCircle
                className="w-5 h-5 shrink-0 mt-0.5 text-red-600 dark:text-red-400"
                aria-hidden="true"
              />
              <div>
                <p className="font-medium">Live rate retrieval encountered an error</p>
                <p className="text-xs text-red-700 dark:text-red-300 mt-0.5">{error}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => loadRates(true)}
              className="px-4 py-2 text-xs font-medium text-white bg-red-700 hover:bg-red-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Retry Fetch
            </button>
          </div>
        )}

        <CardPaymentCalculator
          banks={banks}
          fxData={fxData}
          isBanksLoading={isLoading}
          isFxLoading={isFxLoading}
          fxError={fxError}
          onRetryFx={() => loadFxRates(true)}
        />

        {(banks.length > 0 || isLoading) && (
          <RatesTable banks={banks} isLoading={isLoading} />
        )}

        <SourcesFooter sources={data?.sources ?? []} />
      </main>
    </div>
  );
}
