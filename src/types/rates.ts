export type BankId =
  | 'city-bank'
  | 'eastern-bank'
  | 'ucb-bank'
  | 'brac-bank'
  | 'mtb-bank'
  | 'prime-bank';

export interface BankRate {
  id: BankId;
  name: string;
  fullName: string;
  shortCode: string;
  cardSettlementRate: number | null;
  cardRateBasis: string;
  cashBuyRate: number | null;
  cashSellRate: number | null;
  ttCleanRate: number | null;
  effectiveDate: string;
  notes: string;
  officialRateUrl: string;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface RatesResponse {
  fetchedAt: string;
  rateDateLabel: string;
  requestedDate?: string;
  availableDates?: string[];
  currencyPair: 'USD/BDT';
  banks: BankRate[];
  sources: GroundingSource[];
  cached: boolean;
  summaryNote: string;
}

export type CardNetwork = 'mastercard' | 'visa' | 'unionpay';

export interface NetworkFxSnapshot {
  network: CardNetwork;
  rateDate: string;
  provider: string;
  rates: Record<string, number>;
}

export interface FxRatesResponse {
  base: 'USD';
  updatedAt: string;
  provider: string;
  rates: Record<string, number>;
  networks?: Partial<Record<CardNetwork, NetworkFxSnapshot>>;
  cached: boolean;
}
