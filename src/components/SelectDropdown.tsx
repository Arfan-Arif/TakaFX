import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  code?: string;
  secondary?: string;
  groupLabel?: string;
}

interface SelectDropdownProps<T extends string> {
  id: string;
  label: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
}

export function SelectDropdown<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
  placeholder = 'Select',
}: SelectDropdownProps<T>) {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const labelId = useId();
  const listboxId = useId();

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : null;

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const targetIdx = selectedIndex >= 0 ? selectedIndex : 0;
    setHighlightedIndex(targetIdx);
  }, [isOpen, selectedIndex]);

  useEffect(() => {
    if (!isOpen || highlightedIndex < 0) return;
    const el = optionRefs.current[highlightedIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, highlightedIndex]);

  const handleSelect = (nextValue: T) => {
    onChange(nextValue);
    setIsOpen(false);
  };

  const handleTriggerKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      setHighlightedIndex((prev) => {
        if (options.length === 0) return -1;
        if (event.key === 'ArrowDown') {
          return prev < options.length - 1 ? prev + 1 : 0;
        }
        return prev > 0 ? prev - 1 : options.length - 1;
      });
      return;
    }

    if (event.key === 'Home' && isOpen) {
      event.preventDefault();
      setHighlightedIndex(0);
      return;
    }

    if (event.key === 'End' && isOpen) {
      event.preventDefault();
      setHighlightedIndex(options.length - 1);
      return;
    }

    if ((event.key === 'Enter' || event.key === ' ') && isOpen) {
      event.preventDefault();
      const target = options[highlightedIndex];
      if (target) {
        handleSelect(target.value);
      }
      return;
    }

    if (event.key === 'Tab' && isOpen) {
      setIsOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative space-y-1.5">
      <label
        id={labelId}
        htmlFor={id}
        className="block text-xs font-medium text-slate-600 dark:text-slate-400"
      >
        {label}
      </label>

      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-labelledby={`${labelId} ${id}`}
        aria-controls={isOpen ? listboxId : undefined}
        onClick={() => setIsOpen((prev) => !prev)}
        onKeyDown={handleTriggerKeyDown}
        className={`w-full min-h-[40px] px-3 py-2 flex items-center justify-between gap-2 text-left text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border rounded-lg transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 ${
          isOpen
            ? 'border-emerald-600 dark:border-emerald-500 ring-2 ring-emerald-600/15'
            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selectedOption ? (
            <>
              {selectedOption.code && (
                <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 shrink-0">
                  {selectedOption.code}
                </span>
              )}
              <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                {selectedOption.label}
              </span>
            </>
          ) : (
            <span className="truncate text-slate-400 dark:text-slate-500">{placeholder}</span>
          )}
        </span>

        <span className="flex items-center gap-2 shrink-0">
          {selectedOption?.secondary && (
            <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
              {selectedOption.secondary}
            </span>
          )}
          <ChevronDown
            className={`w-4 h-4 text-slate-400 dark:text-slate-500 transition-transform duration-150 ${
              isOpen ? 'rotate-180 text-emerald-700 dark:text-emerald-400' : ''
            }`}
            aria-hidden="true"
          />
        </span>
      </button>

      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          aria-labelledby={labelId}
          className="absolute left-0 right-0 mt-1.5 z-40 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg shadow-slate-900/10 dark:shadow-black/50 overflow-hidden"
        >
          <div className="max-h-72 overflow-y-auto p-1.5">
            {options.map((option, idx) => {
              const isSelected = option.value === value;
              const isHighlighted = idx === highlightedIndex;
              const prevGroup = idx > 0 ? options[idx - 1].groupLabel : undefined;
              const showGroupHeader = Boolean(option.groupLabel && option.groupLabel !== prevGroup);

              return (
                <div key={option.value}>
                  {showGroupHeader && (
                    <div
                      className={`px-2.5 py-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500 ${
                        idx > 0 ? 'mt-1.5 pt-2 border-t border-slate-100 dark:border-slate-800' : ''
                      }`}
                    >
                      {option.groupLabel}
                    </div>
                  )}
                  <button
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => handleSelect(option.value)}
                    className={`w-full min-h-[38px] px-2.5 py-1.5 flex items-center justify-between gap-2 text-left rounded-lg transition-colors duration-100 ${
                      isSelected
                        ? 'bg-emerald-50/90 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                        : isHighlighted
                          ? 'bg-slate-100 dark:bg-slate-800/70 text-slate-900 dark:text-slate-100'
                          : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {option.code && (
                        <span
                          className={`font-mono text-xs font-semibold w-9 shrink-0 ${
                            isSelected
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {option.code}
                        </span>
                      )}
                      <span className="text-sm truncate font-medium">{option.label}</span>
                    </span>

                    <span className="flex items-center gap-2 shrink-0">
                      {option.secondary && (
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            isSelected
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {option.secondary}
                        </span>
                      )}
                      <Check
                        className={`w-4 h-4 shrink-0 ${
                          isSelected
                            ? 'text-emerald-700 dark:text-emerald-400 opacity-100'
                            : 'opacity-0'
                        }`}
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
