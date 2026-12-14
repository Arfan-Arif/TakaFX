import { ExternalLink } from 'lucide-react';
import type { GroundingSource } from '../types/rates';

interface SourcesFooterProps {
  sources: GroundingSource[];
}

export function SourcesFooter({ sources }: SourcesFooterProps) {
  if (sources.length === 0) return null;

  return (
    <footer className="pt-4 pb-10 border-t border-slate-200 dark:border-slate-800">
      <details className="group text-xs text-slate-500 dark:text-slate-400">
        <summary className="font-medium text-slate-700 dark:text-slate-300 cursor-pointer select-none hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors list-none flex items-center justify-between">
          <span>Daily exchange rate circular</span>
          <svg
            className="w-4 h-4 text-slate-400 dark:text-slate-500 transition-transform duration-200 group-open:rotate-180"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </summary>
        <ul className="mt-2.5 space-y-1.5 pl-1">
          {sources.map((source) => (
            <li key={source.uri}>
              <a
                href={source.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline underline-offset-4 transition-colors"
              >
                <span>{source.title}</span>
                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      </details>
    </footer>
  );
}
