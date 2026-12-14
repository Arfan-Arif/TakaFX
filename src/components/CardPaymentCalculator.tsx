import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, ExternalLink, RotateCcw } from 'lucide-react';
import type { BankId, BankRate, CardNetwork, FxRatesResponse } from '../types/rates';
import {
  BANK_FEE_VAT_RATE,
  calculateCardPayment,
  CARD_NETWORKS,
  getPresetMarkupPct,
  MAJOR_CURRENCIES,
} from '../utils/cardCalculator';
import { SelectDropdown, type SelectOption } from './SelectDropdown';

interface CardPaymentCalculatorProps {
  banks: BankRate[];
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

function sanitizeDecimalInput(raw: string): string {
  const stripped = raw.replace(/[^0-9.]/g, '');
  const firstDot = stripped.indexOf('.');
  if (firstDot === -1) return stripped;
  return stripped.slice(0, firstDot + 1) + stripped.slice(firstDot + 1).replace(/\./g, '');
}

export function CardPaymentCalculator({
  banks,
  fxData,
  isBanksLoading,
  isFxLoading,
  fxError,
  onRetryFx,
}: CardPaymentCalculatorProps) {
  const [selectedBankId, setSelectedBankId] = useState<BankId>('city-bank');
  const [selectedNetwork, setSelectedNetwork] = useState<CardNetwork>('mastercard');
  const [currency, setCurrency] = useState<string>('JPY');
  const [amountInput, setAmountInput] = useState<string>('1000');
  const [customRateInput, setCustomRateInput] = useState<string>('');
  const [isRateCustomized, setIsRateCustomized] = useState<boolean>(false);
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

  // Sync base markup input to 3.0% (non-USD) unless user entered a custom percentage
  useEffect(() => {
    if (currency === 'USD') {
      setMarkupInput('0.0');
      setIsMarkupCustomized(false);
      return;
    }
    if (!isMarkupCustomized) {
      setMarkupInput(formatPct(presetMarkup));
    }
  }, [currency, presetMarkup, isMarkupCustomized]);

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

  // Sync displayed FX rate to the active network's live rate when not manually customized
  useEffect(() => {
    if (currency === 'USD') {
      setCustomRateInput('1.0000');
      setIsRateCustomized(false);
      return;
    }
    if (!isRateCustomized) {
      setCustomRateInput(
        activeNetworkRate !== null ? formatFxRatio(activeNetworkRate, currency) : ''
      );
    }
  }, [currency, activeNetworkRate, isRateCustomized]);

  const selectedBank = banks.find((b) => b.id === selectedBankId) ?? banks[0] ?? null;

  const parsedAmount = useMemo(() => {
    if (!amountInput.trim()) return null;
    const n = Number.parseFloat(amountInput);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [amountInput]);

  const parsedCustomRate = useMemo(() => {
    if (!customRateInput.trim()) return null;
    const n = Number.parseFloat(customRateInput);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [customRateInput]);

  const parsedBaseMarkup = useMemo(() => {
    if (currency === 'USD') return 0;
    if (!markupInput.trim()) return 0;
    const n = Number.parseFloat(markupInput);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Math.min(n, 25);
  }, [currency, markupInput]);

  const effectiveMarkupPreview =
    currency === 'USD' ? 0 : parsedBaseMarkup * (1 + BANK_FEE_VAT_RATE);

  const calculation = useMemo(
    () =>
      calculateCardPayment({
        amount: parsedAmount,
        currency,
        markupPct: parsedBaseMarkup,
        fxRates: activeRates,
        customRatePerUsd: parsedCustomRate,
        isRateCustomized,
        cardSettlementRate: selectedBank?.cardSettlementRate ?? null,
      }),
    [
      parsedAmount,
      currency,
      parsedBaseMarkup,
      activeRates,
      parsedCustomRate,
      isRateCustomized,
      selectedBank,
    ]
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
      CARD_NETWORKS.map((network) => {
        const snap = fxData?.networks?.[network.id];
        return {
          value: network.id,
          label: network.name,
          secondary: snap?.rateDate ?? undefined,
        };
      }),
    [fxData]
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
    ? `${activeNetworkSnapshot.provider} · ${activeNetworkSnapshot.rateDate}`
    : fxData
      ? fxData.provider
      : null;

  const rateSourceLabel = calculation?.isCustomRate
    ? `Manual ${networkMeta.shortName} rate`
    : activeNetworkSnapshot
      ? `${networkMeta.shortName} · ${activeNetworkSnapshot.rateDate}`
      : 'Market FX';

  return (
    <section
      aria-label="Card payment calculator"
      className="border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 rounded-xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-5">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
          Card Payment Calculator
        </h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          {activeFeedSummary ? (
            <span>{activeFeedSummary}</span>
          ) : fxError ? (
            <button
              type="button"
              onClick={onRetryFx}
              className="inline-flex items-center gap-1.5 text-red-700 dark:text-red-400 hover:underline font-medium"
            >
              <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>FX feed unavailable · Retry</span>
            </button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <SelectDropdown
          id="calc-bank"
          label="Bank"
          value={selectedBankId}
          options={bankOptions}
          onChange={setSelectedBankId}
          placeholder="Select bank"
        />

        <SelectDropdown
          id="calc-network"
          label="Card Network"
          value={selectedNetwork}
          options={networkOptions}
          onChange={(next) => {
            setSelectedNetwork(next);
            setIsRateCustomized(false);
          }}
          placeholder="Select network"
        />

        <SelectDropdown
          id="calc-currency"
          label="Currency"
          value={currency}
          options={currencyOptions}
          onChange={(nextCurrency) => {
            setCurrency(nextCurrency);
            setIsRateCustomized(false);
            setCustomRateInput('');
          }}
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
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="calc-network-rate"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 truncate"
            >
              {networkMeta.shortName} Rate (1 USD =)
            </label>
            <div className="flex items-center gap-2 shrink-0">
              {currency !== 'USD' && isRateCustomized && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setIsRateCustomized(false);
                      setCustomRateInput(
                        activeNetworkRate !== null ? formatFxRatio(activeNetworkRate, currency) : ''
                      );
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                </>
              )}
              <a
                href={networkMeta.calculatorUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
              >
                <span>{networkMeta.calculatorLabel}</span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
          </div>
          <div className="relative flex items-center">
            <input
              id="calc-network-rate"
              type="text"
              inputMode="decimal"
              disabled={currency === 'USD'}
              value={currency === 'USD' ? '1.0000' : customRateInput}
              placeholder={currency === 'USD' ? '1.0000' : 'Enter rate'}
              onChange={(e) => {
                setIsRateCustomized(true);
                setCustomRateInput(sanitizeDecimalInput(e.target.value));
              }}
              className="w-full min-h-[40px] pl-3 pr-12 py-2 font-mono text-sm tabular-nums text-right bg-white dark:bg-slate-950 disabled:bg-slate-50 dark:disabled:bg-slate-900/60 text-slate-900 dark:text-slate-100 disabled:text-slate-500 dark:disabled:text-slate-400 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 transition-colors"
            />
            <span className="absolute right-3 font-mono text-xs font-medium text-slate-400 dark:text-slate-500 pointer-events-none select-none">
              {currency}
            </span>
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
              {currency === 'USD' ? (
                <span className="font-mono text-slate-400 dark:text-slate-500 whitespace-nowrap">
                  Locked 0% · No VAT
                </span>
              ) : (
                <>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    +15% VAT = {formatPct(effectiveMarkupPreview)}%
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
                </>
              )}
            </div>
          </div>
          <div className="relative flex items-center">
            <input
              id="calc-markup"
              type="text"
              inputMode="decimal"
              disabled={currency === 'USD'}
              value={currency === 'USD' ? '0.0' : markupInput}
              placeholder="0.0"
              onChange={(e) => {
                setIsMarkupCustomized(true);
                setMarkupInput(sanitizeDecimalInput(e.target.value));
              }}
              className="w-full min-h-[40px] pl-3 pr-8 py-2 font-mono text-sm tabular-nums text-right bg-white dark:bg-slate-950 disabled:bg-slate-50 dark:disabled:bg-slate-900/60 text-slate-900 dark:text-slate-100 disabled:text-slate-500 dark:disabled:text-slate-400 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 transition-colors"
            />
            <span className="absolute right-3 font-mono text-xs font-medium text-slate-400 dark:text-slate-500 pointer-events-none select-none">
              %
            </span>
          </div>
        </div>
      </div>

      <div className="pt-5 mt-5 border-t border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div className="space-y-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
          {calculation ? (
            <>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono tabular-nums text-slate-700 dark:text-slate-300">
                <span>Base {formatMoney(calculation.baseUsd, '$')}</span>
                <span aria-hidden="true">+</span>
                {currency === 'USD' ? (
                  <span>0% fee (no VAT on USD)</span>
                ) : (
                  <span>
                    {formatPct(calculation.baseMarkupPct)}% fee (
                    {formatMoney(calculation.baseMarkupUsd, '$')}) + 15% VAT (
                    {formatMoney(calculation.vatUsd, '$')}) ={' '}
                    {formatPct(calculation.effectiveMarkupPct)}%
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {currency !== 'USD' && (
                  <>
                    <span>
                      1 USD = {formatFxRatio(calculation.marketRatePerUsd, currency)} {currency} (
                      {rateSourceLabel})
                    </span>
                    <span aria-hidden="true">·</span>
                  </>
                )}
                <span>
                  {selectedBank?.name ?? 'Bank'} card rate:{' '}
                  {calculation.cardSettlementRate !== null
                    ? `৳${calculation.cardSettlementRate.toFixed(2)}`
                    : 'Unavailable'}
                </span>
              </div>
            </>
          ) : fxError && !isRateCustomized ? (
            <span className="text-red-700 dark:text-red-400">
              Live FX unavailable—enter the rate from {networkMeta.calculatorLabel} above or retry.
            </span>
          ) : (
            <span>
              Enter a valid amount and FX rate above zero to calculate USD and BDT totals.
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-8 shrink-0">
          <div className="text-left md:text-right">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {currency === 'USD' ? 'USD Amount' : 'USD Amount (with fee + VAT)'}
            </div>
            <div className="font-mono text-xl sm:text-2xl font-semibold tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
              {calculation ? formatMoney(calculation.totalUsd, '$') : '—'}
            </div>
          </div>

          <div className="text-left md:text-right">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Equivalent BDT ({selectedBank?.name ?? 'Bank'})
            </div>
            <div className="font-mono text-xl sm:text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
              {calculation && calculation.bdtAmount !== null
                ? formatMoney(calculation.bdtAmount, '৳')
                : '—'}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
