import type { BankId, CardNetwork } from '../types/rates';

export type { CardNetwork };

export const BANK_FEE_VAT_RATE = 0.15;

export interface CardNetworkOption {
  id: CardNetwork;
  name: string;
  shortName: string;
  calculatorLabel: string;
  calculatorUrl: string;
}

export const CARD_NETWORKS: CardNetworkOption[] = [
  {
    id: 'mastercard',
    name: 'Mastercard',
    shortName: 'Mastercard',
    calculatorLabel: 'Mastercard Calculator',
    calculatorUrl: 'https://www.mastercard.com/global/en/personal/get-support/convert-currency.html',
  },
  {
    id: 'visa',
    name: 'Visa',
    shortName: 'Visa',
    calculatorLabel: 'Visa Calculator',
    calculatorUrl:
      'https://bd.visa.com/support/consumer/travel-support/exchange-rate-calculator.html',
  },
  {
    id: 'unionpay',
    name: 'UnionPay',
    shortName: 'UnionPay',
    calculatorLabel: 'UnionPay Calculator',
    calculatorUrl: 'https://m.unionpayintl.com/en/rate/',
  },
];

export interface CurrencyOption {
  code: string;
  name: string;
  symbol: string;
  group: 'top' | 'other';
}

export const MAJOR_CURRENCIES: CurrencyOption[] = [
  { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳', group: 'top' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', group: 'top' },
  { code: 'USD', name: 'US Dollar', symbol: '$', group: 'top' },
  { code: 'EUR', name: 'Euro', symbol: '€', group: 'top' },
  { code: 'GBP', name: 'British Pound', symbol: '£', group: 'top' },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', group: 'other' },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED', group: 'other' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', group: 'other' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', group: 'other' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', group: 'other' },
  { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM', group: 'other' },
  { code: 'THB', name: 'Thai Baht', symbol: '฿', group: 'other' },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', group: 'other' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥', group: 'other' },
  { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR', group: 'other' },
  { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$', group: 'other' },
  { code: 'KRW', name: 'South Korean Won', symbol: '₩', group: 'other' },
];

export interface BankMarkupPreset {
  nonUsdMarkupPct: number;
  usdMarkupPct: number;
  note: string;
}

export const BANK_MARKUP_PRESETS: Record<BankId, BankMarkupPreset> = {
  'city-bank': {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
    note: '3.0% bank markup + 15% VAT on fee (0% no VAT on USD)',
  },
  'eastern-bank': {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
    note: '3.0% bank markup + 15% VAT on fee (0% no VAT on USD)',
  },
  'ucb-bank': {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
    note: '3.0% bank markup + 15% VAT on fee (0% no VAT on USD)',
  },
  'brac-bank': {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
    note: '3.0% bank markup + 15% VAT on fee (0% no VAT on USD)',
  },
  'mtb-bank': {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
    note: '3.0% bank markup + 15% VAT on fee (0% no VAT on USD)',
  },
  'prime-bank': {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
    note: '3.0% bank markup + 15% VAT on fee (0% no VAT on USD)',
  },
};

export function getPresetMarkupPct(bankId: BankId, currencyCode: string): number {
  const preset = BANK_MARKUP_PRESETS[bankId] ?? {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
  };
  return currencyCode === 'USD' ? preset.usdMarkupPct : preset.nonUsdMarkupPct;
}

export interface CardCalculationResult {
  amount: number;
  marketRatePerUsd: number;
  isCustomRate: boolean;
  baseUsd: number;
  baseMarkupPct: number;
  vatPct: number;
  effectiveMarkupPct: number;
  baseMarkupUsd: number;
  vatUsd: number;
  markupUsd: number;
  totalUsd: number;
  cardSettlementRate: number | null;
  bdtAmount: number | null;
}

export function calculateCardPayment(params: {
  amount: number | null;
  currency: string;
  markupPct: number | null;
  fxRates: Record<string, number> | null | undefined;
  customRatePerUsd?: number | null;
  isRateCustomized?: boolean;
  cardSettlementRate: number | null;
}): CardCalculationResult | null {
  const {
    amount,
    currency,
    markupPct,
    fxRates,
    customRatePerUsd,
    isRateCustomized = false,
    cardSettlementRate,
  } = params;
  if (amount === null || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  let marketRatePerUsd: number | null = null;
  let usingCustomRate = false;

  if (currency === 'USD') {
    marketRatePerUsd = 1;
  } else if (isRateCustomized) {
    if (
      customRatePerUsd !== null &&
      customRatePerUsd !== undefined &&
      Number.isFinite(customRatePerUsd) &&
      customRatePerUsd > 0
    ) {
      marketRatePerUsd = customRatePerUsd;
      usingCustomRate = true;
    } else {
      return null;
    }
  } else if (fxRates && typeof fxRates[currency] === 'number') {
    marketRatePerUsd = fxRates[currency];
  }

  if (marketRatePerUsd === null || !Number.isFinite(marketRatePerUsd) || marketRatePerUsd <= 0) {
    return null;
  }

  const isUsd = currency === 'USD';
  const baseMarkupPct = isUsd
    ? 0
    : markupPct !== null && Number.isFinite(markupPct) && markupPct >= 0
      ? markupPct
      : 0;
  const vatPct = isUsd ? 0 : baseMarkupPct * BANK_FEE_VAT_RATE;
  const effectiveMarkupPct = baseMarkupPct + vatPct;

  const baseUsd = amount / marketRatePerUsd;
  const baseMarkupUsd = baseUsd * (baseMarkupPct / 100);
  const vatUsd = isUsd ? 0 : baseMarkupUsd * BANK_FEE_VAT_RATE;
  const markupUsd = baseMarkupUsd + vatUsd;
  const totalUsd = baseUsd + markupUsd;
  const bdtAmount =
    cardSettlementRate !== null && Number.isFinite(cardSettlementRate) && cardSettlementRate > 0
      ? totalUsd * cardSettlementRate
      : null;

  return {
    amount,
    marketRatePerUsd,
    isCustomRate: usingCustomRate,
    baseUsd,
    baseMarkupPct,
    vatPct,
    effectiveMarkupPct,
    baseMarkupUsd,
    vatUsd,
    markupUsd,
    totalUsd,
    cardSettlementRate,
    bdtAmount,
  };
}
