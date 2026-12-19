import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CornerDownRight, ExternalLink, RotateCcw } from 'lucide-react';
import type {
  BankId,
  BankRate,
  CardNetwork,
  FxRatesResponse,
  GroundingSource,
} from '../types/rates';
import {
  calculateCardPayment,
  CARD_NETWORKS,
  getPresetMarkupPct,
  MAJOR_CURRENCIES,
} from '../utils/cardCalculator';
import { SelectDropdown, type SelectOption } from './SelectDropdown';

interface CardPaymentCalculatorProps {
  banks: BankRate[];
  sources: GroundingSource[];
  fxData: FxRatesResponse | null;
  isBanksLoading: boolean;
  isFxLoading: boolean;
  fxError: string | null;
  onRetryFx: () => void;
}

function formatMoney(value: number, prefix: string): string {
  return `${prefix}${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatFxRatio(rate: number, code: string): string {
  const digits = code === 'JPY' || code === 'KRW' || code === 'BDT' ? 2 : 4;
  return rate.toFixed(digits);
}

function formatPct(pct: number): string {
  return Math.round(pct * 10) === pct * 10 ? pct.toFixed(1) : pct.toFixed(2);
}

function formatCleanPct(pct: number): string {
  return Number(pct.toFixed(2)).toString();
}

function formatShortDate(raw: string | null | undefined): string | null {
  if (!raw || /^unavailable$/i.test(raw.trim())) return null;
  const match = raw.trim().match(/^(\d{1,2})\s+([A-Za-z]{3})\s+(\d{2,4})/);
  if (match) {
    const yy = match[3].length === 4 ? match[3].slice(2) : match[3];
    return `${match[1]} ${match[2]} ${yy}`;
  }
  return raw.trim();
}

function sanitizeDecimalInput(raw: string): string {
  const stripped = raw.replace(/[^0-9.]/g, '');
  const firstDot = stripped.indexOf('.');
  if (firstDot === -1) return stripped;
  return stripped.slice(0, firstDot + 1) + stripped.slice(firstDot + 1).replace(/\./g, '');
}

export function CardPaymentCalculator({
  banks,
  sources,
  fxData,
  isBanksLoading,
  isFxLoading,
  fxError,
  onRetryFx,
}: CardPaymentCalculatorProps) {
  const [selectedBankId, setSelectedBankId] = useState<BankId>('city-bank');
  const [selectedNetwork, setSelectedNetwork] = useState<CardNetwork>('mastercard');
  const [currency, setCurrency] = useState<string>('USD');
  const [amountInput, setAmountInput] = useState<string>('1');
  const [markupInput, setMarkupInput] = useState<string>('3.0');
  const [isMarkupCustomized, setIsMarkupCustomized] = useState<boolean>(false);

  // Pick the first bank with a valid live card settlement rate once banks arrive
  useEffect(() => {
    if (banks.length === 0) return;
    const current = banks.find((b) => b.id === selectedBankId);
    if (current && current.cardSettlementRate !== null) return;
    const firstValid = banks.find((b) => b.cardSettlementRate !== null);
    if (firstValid) {
      setSelectedBankId(firstValid.id);
    }
  }, [banks, selectedBankId]);

  const networkMeta =
    CARD_NETWORKS.find((n) => n.id === selectedNetwork) ?? CARD_NETWORKS[0];

  const activeNetworkSnapshot = fxData?.networks?.[selectedNetwork] ?? null;

  const activeRates = useMemo(() => {
    return activeNetworkSnapshot?.rates ?? fxData?.rates ?? null;
  }, [activeNetworkSnapshot, fxData]);

  const presetMarkup = getPresetMarkupPct(selectedBankId, currency);

  // Sync base markup input to bank preset (0.0% for USD, 3.0% for others) unless customized
  useEffect(() => {
    if (!isMarkupCustomized) {
      setMarkupInput(formatPct(presetMarkup));
    }
  }, [presetMarkup, isMarkupCustomized]);

  const availableCurrencies = useMemo(() => {
    if (!activeRates) return MAJOR_CURRENCIES;
    const filtered = MAJOR_CURRENCIES.filter(
      (c) => c.code === 'USD' || typeof activeRates[c.code] === 'number'
    );
    return filtered.length > 0 ? filtered : MAJOR_CURRENCIES;
  }, [activeRates]);

  // If fallback FX provider lacks the currently selected currency, switch gracefully
  useEffect(() => {
    if (!activeRates) return;
    if (currency !== 'USD' && typeof activeRates[currency] !== 'number') {
      const next = availableCurrencies.find((c) => c.code === 'EUR') ?? availableCurrencies[0];
      if (next) setCurrency(next.code);
    }
  }, [activeRates, currency, availableCurrencies]);

  const activeNetworkRate = useMemo(() => {
    if (currency === 'USD') return 1;
    const rate = activeRates?.[currency];
    return typeof rate === 'number' && Number.isFinite(rate) && rate > 0 ? rate : null;
  }, [currency, activeRates]);

  const selectedBank = banks.find((b) => b.id === selectedBankId) ?? banks[0] ?? null;

  const selectedBankSource = useMemo(() => {
    if (!selectedBank) return null;
    return (
      sources.find((s) =>
        s.title.toLowerCase().startsWith(selectedBank.name.toLowerCase())
      ) ?? null
    );
  }, [sources, selectedBank]);

  const parsedAmount = useMemo(() => {
    if (!amountInput.trim()) return null;
    const n = Number.parseFloat(amountInput);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [amountInput]);

  const parsedBaseMarkup = useMemo(() => {
    if (!markupInput.trim()) return 0;
    const n = Number.parseFloat(markupInput);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(n, 25);
  }, [markupInput]);

  const calculation = useMemo(
    () =>
      calculateCardPayment({
        amount: parsedAmount,
        currency,
        markupPct: parsedBaseMarkup,
        fxRates: activeRates,
        cardSettlementRate: selectedBank?.cardSettlementRate ?? null,
      }),
    [parsedAmount, currency, parsedBaseMarkup, activeRates, selectedBank]
  );

  const bankOptions = useMemo<SelectOption<BankId>[]>(
    () =>
      banks.map((bank) => ({
        value: bank.id,
        label: bank.name,
        secondary:
          bank.cardSettlementRate !== null
            ? `৳${bank.cardSettlementRate.toFixed(2)}`
            : 'Unavailable',
      })),
    [banks]
  );

  const networkOptions = useMemo<SelectOption<CardNetwork>[]>(
    () =>
      CARD_NETWORKS.map((network) => ({
        value: network.id,
        label: network.name,
      })),
    []
  );

  const currencyOptions = useMemo<SelectOption<string>[]>(
    () =>
      availableCurrencies.map((c) => ({
        value: c.code,
        code: c.code,
        label: c.name,
        secondary: c.symbol,
        groupLabel: c.group === 'top' ? 'Common currencies' : 'Other currencies',
      })),
    [availableCurrencies]
  );

  const isLoadingInitial =
    (isBanksLoading && banks.length === 0) || (isFxLoading && !fxData);

  if (isLoadingInitial) {
    return (
      <section
        aria-label="Card payment calculator"
        className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 sm:p-6 animate-pulse space-y-5"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="h-5 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="h-4 w-36 bg-slate-100 dark:bg-slate-800/70 rounded" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <div key={idx} className="space-y-2">
              <div className="h-3.5 w-24 bg-slate-100 dark:bg-slate-800/70 rounded" />
              <div className="h-10 w-full bg-slate-200 dark:bg-slate-800 rounded-lg" />
            </div>
          ))}
        </div>
        <div className="pt-5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="h-4 w-64 bg-slate-100 dark:bg-slate-800/70 rounded" />
          <div className="flex items-center gap-6">
            <div className="h-8 w-24 bg-slate-200 dark:bg-slate-800 rounded" />
            <div className="h-8 w-28 bg-slate-200 dark:bg-slate-800 rounded" />
          </div>
        </div>
      </section>
    );
  }

  const activeFeedSummary = activeNetworkSnapshot
    ? activeNetworkSnapshot.provider
    : fxData
      ? fxData.provider
      : null;

  return (
    <section
      aria-label="Card payment calculator"
      className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 sm:p-6"
    >
      <div className="flex items-center justify-between gap-2 mb-5">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Card Payment Calculator
        </h2>
        {fxError && (
          <button
            type="button"
            onClick={onRetryFx}
            className="inline-flex items-center gap-1.5 text-xs text-red-700 dark:text-red-400 hover:underline font-medium"
          >
            <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
            <span>FX feed unavailable · Retry</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
        <div className="space-y-1.5">
          <SelectDropdown
            id="calc-bank"
            label="Bank"
            value={selectedBankId}
            options={bankOptions}
            onChange={setSelectedBankId}
            placeholder="Select bank"
          />

          {selectedBank && (() => {
            const shortDate = formatShortDate(selectedBank.effectiveDate);
            return (
              <div className="flex items-center justify-between gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 px-0.5">
                <span className="truncate tabular-nums">
                  FX rate circular{shortDate ? ` · ${shortDate}` : ''}
                </span>
                <a
                  href={selectedBankSource?.uri ?? selectedBank.officialRateUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
                >
                  <span>{selectedBank.name}</span>
                  <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </div>
            );
          })()}
        </div>

        <SelectDropdown
          id="calc-network"
          label="Card Network"
          value={selectedNetwork}
          options={networkOptions}
          onChange={setSelectedNetwork}
          placeholder="Select network"
        />

        <SelectDropdown
          id="calc-currency"
          label="Currency"
          value={currency}
          options={currencyOptions}
          onChange={setCurrency}
          placeholder="Select currency"
        />

        <div className="space-y-1.5">
          <label
            htmlFor="calc-amount"
            className="block text-xs font-medium text-slate-600 dark:text-slate-400"
          >
            Amount
          </label>
          <div className="relative flex items-center">
            <span className="absolute left-3 font-mono text-xs font-medium text-slate-400 dark:text-slate-500 pointer-events-none select-none">
              {currency}
            </span>
            <input
              id="calc-amount"
              type="text"
              inputMode="decimal"
              value={amountInput}
              placeholder="0.00"
              onChange={(e) => setAmountInput(sanitizeDecimalInput(e.target.value))}
              className="w-full min-h-[40px] pl-12 pr-3 py-2 font-mono text-sm tabular-nums text-right bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 transition-colors"
            />
          </div>
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-0.5">
            <span className="font-mono tabular-nums">
              {currency === 'USD'
                ? '1 USD = 1.0000 USD'
                : currency === 'BDT'
                  ? selectedBank !== null && selectedBank.cardSettlementRate !== null
                    ? `1 USD = ${formatFxRatio(selectedBank.cardSettlementRate, 'BDT')} BDT`
                    : '1 USD = 1.0000 BDT'
                  : activeNetworkRate !== null
                    ? `1 USD = ${formatFxRatio(activeNetworkRate, currency)} ${currency}`
                    : '—'}
            </span>
            <a
              href={currency === 'BDT' ? (selectedBank?.officialRateUrl ?? networkMeta.calculatorUrl) : networkMeta.calculatorUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
            >
              <span>{currency === 'BDT' ? (selectedBank?.name ?? 'Bank') : networkMeta.name}</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          </div>
        </div>



        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="calc-markup"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 truncate"
            >
              Bank Markup Fee
            </label>
            <div className="flex items-center gap-2 shrink-0 text-xs">
              <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                +15% VAT
              </span>
              {isMarkupCustomized && (
                <>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMarkupCustomized(false);
                      setMarkupInput(formatPct(presetMarkup));
                    }}
                    className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="relative flex items-center">
            <input
              id="calc-markup"
              type="text"
              inputMode="decimal"
              value={markupInput}
              placeholder="0.0"
              onChange={(e) => {
                setIsMarkupCustomized(true);
                setMarkupInput(sanitizeDecimalInput(e.target.value));
              }}
              className="w-full min-h-[40px] pl-3 pr-8 py-2 font-mono text-sm tabular-nums text-right bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 transition-colors"
            />
            <span className="absolute right-3 font-mono text-xs font-medium text-slate-400 dark:text-slate-500 pointer-events-none select-none">
              %
            </span>
          </div>
        </div>
      </div>

      <div className="pt-5 mt-5 border-t border-dashed border-slate-200 dark:border-slate-800">
        {calculation ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-10 items-end">
            <div className="text-sm">
              <div className="py-2 flex items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800/80">
                <span className="text-slate-600 dark:text-slate-400">Base Price</span>
                <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoney(calculation.baseUsd, '$')}
                </span>
              </div>
              <div className="pt-2 pb-1">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-slate-600 dark:text-slate-400">
                    Markup Fee ({formatCleanPct(calculation.baseMarkupPct)}%)
                  </span>
                  <span className="font-mono font-medium tabular-nums text-slate-900 dark:text-slate-100">
                    {formatMoney(calculation.baseMarkupUsd, '$')}
                  </span>
                </div>
                <div className="mt-1.5 ml-2 pl-3 border-l-2 border-slate-200 dark:border-slate-700/80 flex items-center justify-between gap-4 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <CornerDownRight
                      className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0"
                      aria-hidden="true"
                    />
                    <span>VAT (15%)</span>
                  </span>
                  <span className="font-mono font-medium tabular-nums text-slate-700 dark:text-slate-300">
                    {formatMoney(calculation.vatUsd, '$')}
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-3 md:pt-0 border-t border-dashed border-slate-200 dark:border-slate-800 md:border-t-0 divide-y divide-slate-100 dark:divide-slate-800/80">
              <div className="py-2 flex items-baseline justify-between gap-4">
                <span className="text-sm font-medium text-slate-600 dark:text-slate-400">
                  Total USD
                </span>
                <span className="font-mono text-lg sm:text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                  {formatMoney(calculation.totalUsd, '$')}
                </span>
              </div>
              <div className="pt-2.5 pb-1 flex items-baseline justify-between gap-4">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Equivalent BDT ({selectedBank?.name ?? 'Bank'})
                </span>
                <span className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {calculation.bdtAmount !== null ? formatMoney(calculation.bdtAmount, '৳') : '—'}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            {fxError ? (
              <span className="text-red-700 dark:text-red-400">
                Live FX unavailable—retry to load conversion rates.
              </span>
            ) : (
              <span>Enter a valid amount above zero to calculate USD and BDT totals.</span>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
