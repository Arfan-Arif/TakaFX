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
  { code: 'USD', name: 'US Dollar', symbol: '$', group: 'top' },
  { code: 'BDT', name: 'Bangladeshi Taka', symbol: '৳', group: 'top' },
  { code: 'JPY', name: 'Japanese Yen', symbol: '¥', group: 'top' },
  { code: 'EUR', name: 'Euro', symbol: '€', group: 'top' },
  { code: 'GBP', name: 'British Pound', symbol: '£', group: 'top' },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED', group: 'other' },
  { code: 'AUD', name: 'Australian Dollar', symbol: 'A$', group: 'other' },
  { code: 'BHD', name: 'Bahraini Dinar', symbol: '.د.ب', group: 'other' },
  { code: 'BRL', name: 'Brazilian Real', symbol: 'R$', group: 'other' },
  { code: 'CAD', name: 'Canadian Dollar', symbol: 'C$', group: 'other' },
  { code: 'CHF', name: 'Swiss Franc', symbol: 'CHF', group: 'other' },
  { code: 'CNY', name: 'Chinese Yuan', symbol: '¥', group: 'other' },
  { code: 'DKK', name: 'Danish Krone', symbol: 'kr', group: 'other' },
  { code: 'EGP', name: 'Egyptian Pound', symbol: 'E£', group: 'other' },
  { code: 'HKD', name: 'Hong Kong Dollar', symbol: 'HK$', group: 'other' },
  { code: 'IDR', name: 'Indonesian Rupiah', symbol: 'Rp', group: 'other' },
  { code: 'ILS', name: 'Israeli New Shekel', symbol: '₪', group: 'other' },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', group: 'other' },
  { code: 'KWD', name: 'Kuwaiti Dinar', symbol: 'KD', group: 'other' },
  { code: 'KRW', name: 'South Korean Won', symbol: '₩', group: 'other' },
  { code: 'LKR', name: 'Sri Lankan Rupee', symbol: 'Rs', group: 'other' },
  { code: 'MXN', name: 'Mexican Peso', symbol: '$', group: 'other' },
  { code: 'MYR', name: 'Malaysian Ringgit', symbol: 'RM', group: 'other' },
  { code: 'NOK', name: 'Norwegian Krone', symbol: 'kr', group: 'other' },
  { code: 'NPR', name: 'Nepalese Rupee', symbol: '₨', group: 'other' },
  { code: 'NZD', name: 'New Zealand Dollar', symbol: 'NZ$', group: 'other' },
  { code: 'OMR', name: 'Omani Rial', symbol: 'ر.ع.', group: 'other' },
  { code: 'PHP', name: 'Philippine Peso', symbol: '₱', group: 'other' },
  { code: 'PKR', name: 'Pakistani Rupee', symbol: '₨', group: 'other' },
  { code: 'PLN', name: 'Polish Zloty', symbol: 'zł', group: 'other' },
  { code: 'QAR', name: 'Qatari Riyal', symbol: 'QR', group: 'other' },
  { code: 'RUB', name: 'Russian Ruble', symbol: '₽', group: 'other' },
  { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR', group: 'other' },
  { code: 'SEK', name: 'Swedish Krona', symbol: 'kr', group: 'other' },
  { code: 'SGD', name: 'Singapore Dollar', symbol: 'S$', group: 'other' },
  { code: 'THB', name: 'Thai Baht', symbol: '฿', group: 'other' },
  { code: 'TRY', name: 'Turkish Lira', symbol: '₺', group: 'other' },
  { code: 'TWD', name: 'New Taiwan Dollar', symbol: 'NT$', group: 'other' },
  { code: 'VND', name: 'Vietnamese Dong', symbol: '₫', group: 'other' },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', group: 'other' },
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
    note: '0.0% default on USD, 3.0% on other currencies (+ 15% VAT on fee)',
  },
  'eastern-bank': {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
    note: '0.0% default on USD, 3.0% on other currencies (+ 15% VAT on fee)',
  },
  'ucb-bank': {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
    note: '0.0% default on USD, 3.0% on other currencies (+ 15% VAT on fee)',
  },
  'brac-bank': {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
    note: '0.0% default on USD, 3.0% on other currencies (+ 15% VAT on fee)',
  },
  'mtb-bank': {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
    note: '0.0% default on USD, 3.0% on other currencies (+ 15% VAT on fee)',
  },
  'prime-bank': {
    nonUsdMarkupPct: 3.0,
    usdMarkupPct: 0.0,
    note: '0.0% default on USD, 3.0% on other currencies (+ 15% VAT on fee)',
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
  cardSettlementRate: number | null;
}): CardCalculationResult | null {
  const { amount, currency, markupPct, fxRates, cardSettlementRate } = params;
  if (amount === null || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }

  const marketRatePerUsd =
    currency === 'USD'
      ? 1
      : currency === 'BDT'
        ? cardSettlementRate !== null && Number.isFinite(cardSettlementRate) && cardSettlementRate > 0
          ? cardSettlementRate
          : null
        : fxRates && typeof fxRates[currency] === 'number'
          ? fxRates[currency]
          : null;

  if (marketRatePerUsd === null || !Number.isFinite(marketRatePerUsd) || marketRatePerUsd <= 0) {
    return null;
  }

  const baseMarkupPct =
    markupPct !== null && Number.isFinite(markupPct) && markupPct >= 0 ? markupPct : 0;
  const vatPct = baseMarkupPct * BANK_FEE_VAT_RATE;
  const effectiveMarkupPct = baseMarkupPct + vatPct;

  const baseUsd = amount / marketRatePerUsd;
  const baseMarkupUsd = baseUsd * (baseMarkupPct / 100);
  const vatUsd = baseMarkupUsd * BANK_FEE_VAT_RATE;
  const markupUsd = baseMarkupUsd + vatUsd;
  const totalUsd = baseUsd + markupUsd;
  const bdtAmount =
    currency === 'BDT'
      ? amount + (amount * (baseMarkupPct / 100)) + (amount * (baseMarkupPct / 100) * BANK_FEE_VAT_RATE)
      : cardSettlementRate !== null && Number.isFinite(cardSettlementRate) && cardSettlementRate > 0
        ? totalUsd * cardSettlementRate
        : null;

  return {
    amount,
    marketRatePerUsd,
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
