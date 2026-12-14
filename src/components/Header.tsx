import { Monitor, Moon, RefreshCw, Sun } from 'lucide-react';

export type ThemeMode = 'auto' | 'light' | 'dark';

interface HeaderProps {
  onRefresh: () => void;
  isRefreshing: boolean;
  themeMode: ThemeMode;
  onToggleTheme: () => void;
}

export function Header({ onRefresh, isRefreshing, themeMode, onToggleTheme }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm border-b border-slate-200 dark:border-slate-800">
      <div className="max-w-[800px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <a
          href="#top"
          className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 rounded"
        >
          TakaFX
        </a>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            aria-label="Refresh rates"
            title="Refresh rates"
            className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-50 rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
          >
            <RefreshCw
              className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={`Theme: ${
              themeMode === 'auto' ? 'Auto' : themeMode === 'light' ? 'Light' : 'Dark'
            }. Click to switch.`}
            title={`Theme: ${
              themeMode === 'auto' ? 'Auto (System)' : themeMode === 'light' ? 'Light' : 'Dark'
            }`}
            className="p-2 min-h-[36px] min-w-[36px] inline-flex items-center justify-center border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-50 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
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
      </div>
    </header>
  );
}
