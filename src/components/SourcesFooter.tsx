import { ExternalLink } from 'lucide-react';
import type { GroundingSource } from '../types/rates';

interface SourcesFooterProps {
  sources: GroundingSource[];
}

export function SourcesFooter({ sources }: SourcesFooterProps) {
  if (sources.length === 0) return null;

  return (
    <footer className="pt-2 pb-10">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
        <span>Official daily circulars:</span>
        {sources.map((source) => (
          <a
            key={source.uri}
            href={source.uri}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline underline-offset-4 transition-colors"
          >
            <span>{source.title}</span>
            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
          </a>
        ))}
      </div>
    </footer>
  );
}
