import type { BankId, BankRate, GroundingSource, RatesResponse } from '../types/rates';
import { normalizeDateLabel, toIsoDateKey } from './formatDate';

const STORAGE_KEY = 'takafx:rate-history:v1';

interface BankCatalogEntry {
  id: BankId;
  name: string;
  fullName: string;
  shortCode: string;
  officialRateUrl: string;
}

export const BANK_CATALOG: BankCatalogEntry[] = [
  {
    id: 'city-bank',
    name: 'City Bank',
    fullName: 'The City Bank PLC',
    shortCode: 'CITY',
    officialRateUrl: 'https://citybankplc.com/exchange-rates',
  },
  {
    id: 'eastern-bank',
    name: 'Eastern Bank',
    fullName: 'Eastern Bank PLC',
    shortCode: 'EBL',
    officialRateUrl: 'https://www.ebl.com.bd/forexrate',
  },
  {
    id: 'ucb-bank',
    name: 'UCB Bank',
    fullName: 'United Commercial Bank PLC',
    shortCode: 'UCB',
    officialRateUrl: 'https://www.ucb.com.bd/rates/fx-interest-rates/',
  },
  {
    id: 'brac-bank',
    name: 'BRAC Bank',
    fullName: 'BRAC Bank PLC',
    shortCode: 'BRAC',
    officialRateUrl: 'https://www.bracbank.com/en/page/rates-money-market',
  },
  {
    id: 'mtb-bank',
    name: 'MTB Bank',
    fullName: 'Mutual Trust Bank PLC',
    shortCode: 'MTB',
    officialRateUrl: 'https://www.mutualtrustbank.com/',
  },
  {
    id: 'prime-bank',
    name: 'Prime Bank',
    fullName: 'Prime Bank PLC',
    shortCode: 'PRIME',
    officialRateUrl: 'https://www.primebank.com.bd/exchange-rate',
  },
];

interface StoredDaySnapshot {
  isoDate: string;
  banks: Partial<Record<BankId, BankRate>>;
  sources: Partial<Record<BankId, GroundingSource>>;
  syncedAt: string;
}

interface StoredArchive {
  version: 1;
  byDate: Record<string, StoredDaySnapshot>;
}

function hasValidBankRate(rate: BankRate | null | undefined): boolean {
  if (!rate) return false;
  return (
    rate.cardSettlementRate !== null ||
    rate.cashBuyRate !== null ||
    rate.cashSellRate !== null
  );
}

function readArchive(): StoredArchive {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return { version: 1, byDate: {} };
    }
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { version: 1, byDate: {} };
    const parsed = JSON.parse(raw) as Partial<StoredArchive>;
    if (parsed && typeof parsed.byDate === 'object' && parsed.byDate !== null) {
      return { version: 1, byDate: parsed.byDate };
    }
  } catch {
    // ignore corrupt or unavailable storage
  }
  return { version: 1, byDate: {} };
}

function writeArchive(archive: StoredArchive): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(archive));
  } catch {
    // ignore storage quota errors gracefully
  }
}

function findSourceForBank(
  bank: BankRate,
  sources: GroundingSource[]
): GroundingSource | undefined {
  return sources.find(
    (s) =>
      s.title.toLowerCase().startsWith(bank.name.toLowerCase()) ||
      s.title.toLowerCase().includes(bank.shortCode.toLowerCase())
  );
}

/**
 * Saves valid bank rates from a server response into browser localStorage
 * under each bank's own effective date (YYYY-MM-DD).
 * Never overwrites previously stored valid rates with null/unavailable values.
 */
export function saveRatesSnapshot(
  response: RatesResponse,
  requestedDateIso?: string
): StoredArchive {
  const archive = readArchive();
  const nowIso = new Date().toISOString();

  const ensureDay = (isoDate: string): StoredDaySnapshot => {
    if (!archive.byDate[isoDate]) {
      archive.byDate[isoDate] = {
        isoDate,
        banks: {},
        sources: {},
        syncedAt: nowIso,
      };
    }
    return archive.byDate[isoDate];
  };

  for (const bank of response.banks) {
    if (!hasValidBankRate(bank)) continue;
    const bankIso = toIsoDateKey(bank.effectiveDate) ?? requestedDateIso;
    if (!bankIso) continue;

    const normalizedDate = normalizeDateLabel(bank.effectiveDate);
    const day = ensureDay(bankIso);
    day.banks[bank.id] = {
      ...bank,
      effectiveDate: normalizedDate,
    };

    const src = findSourceForBank(bank, response.sources);
    if (src) {
      day.sources[bank.id] = {
        title: `${bank.name} (${normalizedDate})`,
        uri: src.uri,
      };
    }
    day.syncedAt = nowIso;
  }

  // Record that requestedDateIso was checked (including holidays/partial days)
  // so subsequent selections of that date serve from localStorage without hitting the server.
  if (requestedDateIso) {
    const day = ensureDay(requestedDateIso);
    day.syncedAt = nowIso;
  }

  writeArchive(archive);
  return archive;
}

export function getStoredAvailableDates(extraDates: string[] = []): string[] {
  const archive = readArchive();
  const dates = new Set<string>(extraDates);

  for (const [isoDate, snapshot] of Object.entries(archive.byDate)) {
    const hasAny = Object.values(snapshot.banks).some((b) => hasValidBankRate(b));
    if (hasAny) {
      dates.add(isoDate);
    }
  }

  return [...dates].sort((a, b) => b.localeCompare(a));
}

export function getStoredRatesResponse(
  isoDate: string,
  extraAvailableDates: string[] = []
): RatesResponse | null {
  const archive = readArchive();
  const snapshot = archive.byDate[isoDate];
  if (!snapshot) return null;

  const dateLabel = normalizeDateLabel(isoDate);
  const sources: GroundingSource[] = [];

  const banks: BankRate[] = BANK_CATALOG.map((meta) => {
    const saved = snapshot.banks[meta.id];
    if (saved && hasValidBankRate(saved)) {
      const src = snapshot.sources[meta.id];
      if (src && !sources.some((s) => s.uri === src.uri)) {
        sources.push(src);
      }
      return {
        ...saved,
        effectiveDate: normalizeDateLabel(saved.effectiveDate),
      };
    }

    return {
      id: meta.id,
      name: meta.name,
      fullName: meta.fullName,
      shortCode: meta.shortCode,
      cardSettlementRate: null,
      cardRateBasis: 'Not stored',
      cashBuyRate: null,
      cashSellRate: null,
      ttCleanRate: null,
      effectiveDate: 'Not published',
      notes: 'No rate sheet stored for this date.',
      officialRateUrl: meta.officialRateUrl,
    };
  });

  return {
    fetchedAt: snapshot.syncedAt,
    rateDateLabel: dateLabel,
    requestedDate: isoDate,
    availableDates: getStoredAvailableDates(extraAvailableDates),
    currencyPair: 'USD/BDT',
    banks,
    sources,
    cached: true,
    summaryNote: `Loaded from browser storage for ${dateLabel}.`,
  };
}

/**
 * Merges a fresh server response with any already-stored local bank rates for the
 * corresponding date(s) so refreshing or re-checking never drops banks whose PDF was removed.
 */
export function mergeResponseWithLocalHistory(
  response: RatesResponse,
  requestedDateIso?: string
): RatesResponse {
  const archive = saveRatesSnapshot(response, requestedDateIso);
  const targetIso =
    requestedDateIso ?? toIsoDateKey(response.rateDateLabel) ?? undefined;

  if (!targetIso || !archive.byDate[targetIso]) {
    return {
      ...response,
      availableDates: getStoredAvailableDates(response.availableDates),
    };
  }

  const snapshot = archive.byDate[targetIso];
  const mergedSources = [...response.sources];

  const mergedBanks = response.banks.map((bank) => {
    if (hasValidBankRate(bank)) {
      return bank;
    }
    const saved = snapshot.banks[bank.id];
    if (saved && hasValidBankRate(saved)) {
      const savedSrc = snapshot.sources[bank.id];
      if (savedSrc && !mergedSources.some((s) => s.uri === savedSrc.uri)) {
        mergedSources.push(savedSrc);
      }
      return {
        ...saved,
        effectiveDate: normalizeDateLabel(saved.effectiveDate),
      };
    }
    return bank;
  });

  return {
    ...response,
    banks: mergedBanks,
    sources: mergedSources,
    availableDates: getStoredAvailableDates(response.availableDates),
  };
}

/**
 * Returns the most recent snapshot stored in browser localStorage (used as offline fallback).
 */
export function getLatestStoredRatesFallback(): RatesResponse | null {
  const dates = getStoredAvailableDates();
  if (dates.length === 0) return null;
  return getStoredRatesResponse(dates[0], dates);
}
