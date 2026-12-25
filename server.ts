import 'dotenv/config';
import express from 'express';
import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { getDocumentProxy } from 'unpdf';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  BankId,
  BankRate,
  CardNetwork,
  FxRatesResponse,
  GroundingSource,
  NetworkFxSnapshot,
  RatesResponse,
} from './src/types/rates.ts';
import { getDhakaTodayIso, normalizeDateLabel, toIsoDateKey } from './src/utils/formatDate.ts';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const FETCH_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/pdf,*/*',
};

interface BankMeta {
  id: BankId;
  name: string;
  fullName: string;
  shortCode: string;
  officialRateUrl: string;
}

const TARGET_BANKS: BankMeta[] = [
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
    officialRateUrl: 'https://www.bracbank.com/en/page/money-exchange-rate',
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

let cachedRates: { data: RatesResponse; expiresAt: number } | null = null;
let inFlightPromise: Promise<RatesResponse> | null = null;
let cachedFxRates: { data: FxRatesResponse; expiresAt: number } | null = null;
let inFlightFxPromise: Promise<FxRatesResponse> | null = null;
const historicalCache = new Map<string, { data: RatesResponse; expiresAt: number }>();
const inFlightHistorical = new Map<string, Promise<RatesResponse>>();

const LAST_GOOD_CACHE_PATH = '/tmp/takafx-last-rates.json';
const HISTORY_DIR = path.resolve(__dirname, '.data');
const HISTORY_PATH = path.join(HISTORY_DIR, 'rate-history.json');

interface DayArchiveRecord {
  banks: Partial<Record<BankId, BankRate>>;
  sources: Partial<Record<BankId, GroundingSource>>;
  updatedAt: string;
}

interface StoredHistory {
  byDate: Record<string, DayArchiveRecord>;
}

let historyStore: StoredHistory | null = null;

function getHistoryStore(): StoredHistory {
  if (historyStore) return historyStore;
  try {
    if (fs.existsSync(HISTORY_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8')) as StoredHistory;
      if (parsed && typeof parsed.byDate === 'object' && parsed.byDate !== null) {
        historyStore = parsed;
        return historyStore;
      }
    }
  } catch {
    // ignore corrupt history file and start fresh
  }
  historyStore = { byDate: {} };
  return historyStore;
}

function persistHistoryStore(): void {
  if (!historyStore) return;
  try {
    if (!fs.existsSync(HISTORY_DIR)) {
      fs.mkdirSync(HISTORY_DIR, { recursive: true });
    }
    fs.writeFileSync(HISTORY_PATH, JSON.stringify(historyStore, null, 2), 'utf8');
  } catch (err) {
    console.warn('Failed to persist rate history:', err);
  }
}

function archiveRatesToHistory(
  entries: Array<{ rate: BankRate; source?: GroundingSource }>
): void {
  const store = getHistoryStore();
  let modified = false;

  for (const { rate, source } of entries) {
    if (
      rate.cardSettlementRate === null &&
      rate.cashBuyRate === null &&
      rate.cashSellRate === null
    ) {
      continue;
    }
    const isoDate = toIsoDateKey(rate.effectiveDate);
    if (!isoDate) continue;

    const normalizedDate = normalizeDateLabel(rate.effectiveDate);
    if (!store.byDate[isoDate]) {
      store.byDate[isoDate] = {
        banks: {},
        sources: {},
        updatedAt: new Date().toISOString(),
      };
    }

    store.byDate[isoDate].banks[rate.id] = {
      ...rate,
      effectiveDate: normalizedDate,
    };
    if (source) {
      store.byDate[isoDate].sources[rate.id] = {
        ...source,
        title: `${rate.name} (${normalizedDate})`,
      };
    }
    store.byDate[isoDate].updatedAt = new Date().toISOString();
    modified = true;
  }

  if (modified) {
    persistHistoryStore();
  }
}

interface ArchivePdfEntry {
  isoDate: string;
  pdfUrl: string;
  title?: string;
  revised?: boolean;
}

let cityIndexCache: {
  html: string;
  cookieJarPath: string;
  reports: ArchivePdfEntry[];
  expiresAt: number;
} | null = null;
let eblIndexCache: { items: ArchivePdfEntry[]; expiresAt: number } | null = null;
let primeIndexCache: { items: ArchivePdfEntry[]; expiresAt: number } | null = null;

function getAvailableDatesSorted(): string[] {
  const dates = new Set<string>();
  const store = getHistoryStore();
  for (const key of Object.keys(store.byDate)) {
    dates.add(key);
  }
  for (const entry of cityIndexCache?.reports ?? []) {
    dates.add(entry.isoDate);
  }
  for (const entry of eblIndexCache?.items ?? []) {
    dates.add(entry.isoDate);
  }
  for (const entry of primeIndexCache?.items ?? []) {
    dates.add(entry.isoDate);
  }
  return [...dates].sort((a, b) => b.localeCompare(a));
}

async function fetchWithTimeout(
  url: string,
  timeoutMs = 10000,
  customHeaders?: Record<string, string>
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: customHeaders ?? FETCH_HEADERS,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextSmart(url: string, altUrl?: string): Promise<string> {
  const attempts: Array<{ target: string; headers: Record<string, string> }> = [
    { target: url, headers: FETCH_HEADERS },
    { target: altUrl ?? url, headers: { 'User-Agent': 'curl/8.5.0', Accept: '*/*' } },
  ];

  for (const attempt of attempts) {
    try {
      const res = await fetchWithTimeout(attempt.target, 10000, attempt.headers);
      if (!res.ok) continue;
      const text = await res.text();
      if (text.includes('One moment, please...') || text.includes('wsidchk')) {
        continue;
      }
      return text;
    } catch {
      // try next attempt
    }
  }
  throw new Error(`Blocked by upstream challenge or unreachable: ${url}`);
}

async function extractPdfRowsFromBuffer(buf: Uint8Array): Promise<string[]> {
  const header = Buffer.from(buf.slice(0, 5)).toString();
  if (!header.startsWith('%PDF')) {
    throw new Error('Invalid PDF payload received');
  }
  const pdf = await getDocumentProxy(buf);
  const rows: string[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const lines = new Map<number, Array<{ x: number; str: string }>>();

    for (const rawItem of tc.items) {
      const item = rawItem as { str?: string; transform?: number[] };
      if (!item.str || !item.str.trim() || !item.transform) continue;
      const y = Math.round(item.transform[5] / 3) * 3;
      const x = item.transform[4];
      if (!lines.has(y)) lines.set(y, []);
      lines.get(y)!.push({ x, str: item.str.trim() });
    }

    const sortedYs = [...lines.keys()].sort((a, b) => b - a);
    for (const y of sortedYs) {
      const items = lines.get(y)!.sort((a, b) => a.x - b.x);
      rows.push(items.map((i) => i.str).join(' | '));
    }
  }

  return rows;
}

async function extractPdfRows(pdfUrl: string): Promise<string[]> {
  let res = await fetchWithTimeout(pdfUrl, 20000);
  if (!res.ok || !(res.headers.get('content-type') || '').includes('pdf')) {
    res = await fetchWithTimeout(pdfUrl, 20000, {
      'User-Agent': 'curl/8.5.0',
      Accept: '*/*',
    });
  }
  if (!res.ok) {
    throw new Error(`PDF download failed (${res.status}) for ${pdfUrl}`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  return extractPdfRowsFromBuffer(buf);
}

function solveSiteShieldChallenge(html: string, baseUrl: string): string {
  const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const mainScript = scripts.find((s) => s.includes('wsidchk'));
  if (!mainScript) {
    throw new Error('SiteShield challenge script not found');
  }

  interface MockElement {
    tagName: string;
    name?: string;
    value?: unknown;
    children: MockElement[];
    style: Record<string, unknown>;
    appendChild: (child: MockElement) => void;
    submit: () => void;
  }

  let submittedForm: (MockElement & { action?: string }) | null = null;
  let domReadyCb: (() => void) | null = null;
  let timerCb: (() => void) | null = null;

  const makeEl = (tag: string): MockElement => ({
    tagName: tag,
    children: [],
    style: {},
    appendChild(child: MockElement) {
      this.children.push(child);
    },
    submit() {
      submittedForm = this;
    },
  });

  function PluginArray() {}
  function Plugin() {}
  function MimeTypeArray() {}
  function MimeType() {}
  const plugins = Object.create(PluginArray.prototype) as { length: number; [k: number]: unknown };
  plugins.length = 1;
  plugins[0] = Object.create(Plugin.prototype);
  const mimeTypes = Object.create(MimeTypeArray.prototype) as { length: number; [k: number]: unknown };
  mimeTypes.length = 1;
  mimeTypes[0] = Object.create(MimeType.prototype);

  const doc = {
    getElementById: () => makeEl('div'),
    createElement: (tag: string) => makeEl(tag),
    addEventListener: (_ev: string, cb: () => void) => {
      domReadyCb = cb;
    },
    attachEvent: (_ev: string, cb: () => void) => {
      domReadyCb = cb;
    },
  };

  const win = {
    document: doc,
    navigator: {
      userAgent: 'Mozilla/5.0',
      appVersion: '5.0',
      language: 'en-US',
      languages: ['en-US'],
      plugins,
      mimeTypes,
    },
    outerWidth: 1440,
    outerHeight: 900,
    addEventListener: () => {},
  };

  vm.runInNewContext(
    mainScript,
    {
      window: win,
      document: doc,
      navigator: win.navigator,
      PluginArray,
      Plugin,
      MimeTypeArray,
      MimeType,
      URLSearchParams,
      setTimeout: (fn: () => void) => {
        timerCb = fn;
        return 1;
      },
      XMLHttpRequest: class {
        open() {}
        send() {}
      },
    },
    { timeout: 500 }
  );

  if (domReadyCb) (domReadyCb as () => void)();
  if (timerCb) (timerCb as () => void)();

  const form = submittedForm as (MockElement & { action?: string }) | null;
  if (!form || !form.action) {
    throw new Error('SiteShield form submission failed');
  }

  const params = new URLSearchParams();
  for (const child of form.children) {
    if (child.name) params.set(child.name, String(child.value ?? ''));
  }

  const verifyUrl = new URL(form.action, baseUrl);
  verifyUrl.search = params.toString();
  return verifyUrl.toString();
}

async function getCityBankIndex(
  forceRefresh = false
): Promise<{ html: string; cookieJarPath: string; reports: ArchivePdfEntry[] }> {
  if (!forceRefresh && cityIndexCache && Date.now() < cityIndexCache.expiresAt) {
    return cityIndexCache;
  }

  const url = TARGET_BANKS[0].officialRateUrl;
  const cookieJarPath = '/tmp/takafx-city-cookies.txt';

  let { stdout: html } = await execFileAsync(
    'curl',
    ['-sL', '--http1.1', '-m', '15', '-b', cookieJarPath, '-c', cookieJarPath, url],
    { maxBuffer: 4 * 1024 * 1024 }
  );

  if (html.includes('wsidchk') || html.includes('One moment, please...')) {
    const verifyUrl = solveSiteShieldChallenge(html, url);
    const step2 = await execFileAsync(
      'curl',
      ['-sL', '--http1.1', '-m', '15', '-b', cookieJarPath, '-c', cookieJarPath, verifyUrl],
      { maxBuffer: 4 * 1024 * 1024 }
    );
    html = step2.stdout;
  }

  if (html.includes('wsidchk') || html.includes('One moment, please...')) {
    throw new Error('City Bank challenge did not resolve');
  }

  // Next.js RSC payloads serialize JSON inside JS strings with escaped quotes (\")
  const normalizedHtml = html.replace(/\\"/g, '"');
  const reports: ArchivePdfEntry[] = [];

  const reportMatch = normalizedHtml.match(/"forex_rates_report":(\[[^\]]+\])/);
  if (reportMatch) {
    try {
      const parsed = JSON.parse(reportMatch[1]) as Array<{
        id?: number;
        title?: string;
        file?: string;
      }>;
      for (const item of parsed) {
        if (!item.file) continue;
        const pdfUrl = item.file.replace(/\/uploads\/files\/+/, '/uploads/files/');
        const title = item.title ?? '';
        const dateToken = title.match(
          /(\d{1,2}[-/ ](?:\d{1,2}|[A-Za-z]+)[-/ ]\d{2,4})/
        )?.[1];
        const isoDate = toIsoDateKey(dateToken);
        if (isoDate) {
          reports.push({
            isoDate,
            title,
            pdfUrl,
            revised: /revised/i.test(title),
          });
        }
      }
    } catch {
      // fallback below
    }
  }

  if (reports.length === 0) {
    const fallbackPdf = normalizedHtml.match(
      /https:\/\/citybankplc\.com\/uploads\/files\/+currency_files\/\d+\.pdf/i
    );
    const htmlDateMatch = normalizedHtml.match(
      /"forex_rates_report":\[\{[^}]*"title":"[^"]*?(\d{2}-\d{2}-\d{4})"/
    );
    const isoDate = toIsoDateKey(htmlDateMatch?.[1]) ?? getDhakaTodayIso();
    if (fallbackPdf) {
      reports.push({
        isoDate,
        pdfUrl: fallbackPdf[0].replace(/\/uploads\/files\/+/, '/uploads/files/'),
      });
    }
  }

  cityIndexCache = {
    html: normalizedHtml,
    cookieJarPath,
    reports,
    expiresAt: Date.now() + CACHE_TTL_MS,
  };

  return cityIndexCache;
}

async function fetchCityBankHtmlAndPdf(
  targetIsoDate?: string,
  forceRefresh = false
): Promise<{ html: string; pdfUrl?: string; pdfRows?: string[]; reportTitle?: string }> {
  const index = await getCityBankIndex(forceRefresh);

  let selectedReport: ArchivePdfEntry | undefined;
  if (targetIsoDate) {
    selectedReport = index.reports.find((r) => r.isoDate === targetIsoDate);
  } else {
    selectedReport = index.reports[0];
  }

  const pdfUrl = selectedReport?.pdfUrl;
  let pdfRows: string[] | undefined;

  if (pdfUrl) {
    try {
      const pdfRes = await execFileAsync(
        'curl',
        ['-sL', '--http1.1', '-m', '30', '-b', index.cookieJarPath, '-c', index.cookieJarPath, pdfUrl],
        { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 }
      );
      pdfRows = await extractPdfRowsFromBuffer(new Uint8Array(pdfRes.stdout));
    } catch (err) {
      console.warn('City Bank PDF download/parse failed:', err);
    }
  }

  return {
    html: index.html,
    pdfUrl,
    pdfRows,
    reportTitle: selectedReport?.title,
  };
}

function parseNum(value: string | undefined): number | null {
  if (!value) return null;
  const cleaned = value.replace(/,/g, '').trim();
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) && n > 50 && n < 300 ? Math.round(n * 100) / 100 : null;
}

async function fetchCityBankRate(
  targetIsoDate?: string,
  forceRefresh = false
): Promise<{ rate: BankRate; pdfUrl?: string } | null> {
  const meta = TARGET_BANKS[0];
  const { html, pdfUrl, pdfRows, reportTitle } = await fetchCityBankHtmlAndPdf(
    targetIsoDate,
    forceRefresh
  );

  if (targetIsoDate && !pdfUrl) {
    return null;
  }

  let cashBuyRate: number | null = null;
  let cashSellRate: number | null = null;
  let cardSettlementRate: number | null = null;
  let ttCleanRate: number | null = null;
  let effectiveDate = '';
  let circularNo = '';

  if (pdfRows) {
    for (let i = 0; i < pdfRows.length; i++) {
      const row = pdfRows[i];

      const circMatch = row.match(/FEX RATE CIRCULAR NO\.\s*([A-Z0-9/-]+)/i);
      if (circMatch) circularNo = circMatch[1];

      const dateMatch = row.match(/DATE\s*\|\s*([0-9]{1,2}\/[A-Za-z]{3}\/[0-9]{2,4})/i);
      if (dateMatch) effectiveDate = dateMatch[1];

      if (/CASH FOREIGN CURRENCIES/i.test(row)) {
        const nextRows = pdfRows.slice(i + 1, i + 6);
        for (let j = 0; j < nextRows.length; j++) {
          const nr = nextRows[j];
          if (/BUYING/i.test(nr) && cashBuyRate === null) {
            const firstNum = nr.match(/BUYING\s*\|\s*(\d+\.\d+)/i);
            if (firstNum) cashBuyRate = parseNum(firstNum[1]);
            const candidateSellRow = nextRows[j + 1];
            if (candidateSellRow && cashSellRate === null) {
              const sellNum = candidateSellRow.match(/^(\d+\.\d+)\s*\|/);
              if (sellNum) cashSellRate = parseNum(sellNum[1]);
            }
          }
        }
      }

      if (
        i > 0 &&
        /TT CLEAN/i.test(pdfRows[i - 1]) &&
        /\bUSD\b/.test(row) &&
        row.includes('|')
      ) {
        const ttMatch = row.match(
          /(\d+\.\d{2,4})\s*\|\s*(\d+\.\d{2,4})\s*\|\s*USD\s*\|\s*(\d+\.\d{2,4})/i
        );
        if (ttMatch) {
          ttCleanRate = parseNum(ttMatch[3]);
        }
      }

      if (/CARD SETTLEMENT RATE/i.test(row)) {
        const cardRows = pdfRows.slice(i + 1, i + 6);
        for (const cr of cardRows) {
          const matches = [...cr.matchAll(/USD\s*\|\s*(\d+\.\d+)\s*\|\s*(\d+\.\d+)/gi)];
          if (matches.length > 0) {
            const lastMatch = matches[matches.length - 1];
            cardSettlementRate = parseNum(lastMatch[1]);
            break;
          }
        }
      }
    }
  }

  if (!effectiveDate && reportTitle) {
    const titleDate = reportTitle.match(
      /(\d{1,2}[-/ ](?:\d{1,2}|[A-Za-z]+)[-/ ]\d{2,4})/
    )?.[1];
    if (titleDate) effectiveDate = titleDate;
  }

  if (!effectiveDate && !targetIsoDate) {
    const htmlDateMatch = html.match(
      /"forex_rates_report":\[\{[^}]*"title":"[^"]*?(\d{2}-\d{2}-\d{4})"/
    );
    if (htmlDateMatch) {
      effectiveDate = htmlDateMatch[1];
    }
  }

  // Only fall back to live homepage JSON widget when requesting latest (or matching latest date)
  const latestTitleIso = toIsoDateKey(
    html.match(/"forex_rates_report":\[\{[^}]*"title":"[^"]*?(\d{2}-\d{2}-\d{4})"/)?.[1]
  );
  if (!targetIsoDate || (latestTitleIso && targetIsoDate === latestTitleIso)) {
    const jsonUsd = html.match(
      /"code":"USD","name":"US Dollar"[^}]*"buying":"([\d.]+)","selling":"([\d.]+)"/
    );
    if (jsonUsd) {
      const jsonBuy = parseNum(jsonUsd[1]);
      const jsonSell = parseNum(jsonUsd[2]);
      if (ttCleanRate === null) ttCleanRate = jsonBuy;
      if (cardSettlementRate === null) cardSettlementRate = jsonSell;
      if (cashBuyRate === null) cashBuyRate = jsonBuy;
      if (cashSellRate === null) cashSellRate = jsonSell;
    }
  }

  if (cardSettlementRate === null && cashBuyRate === null && cashSellRate === null) {
    if (targetIsoDate) return null;
    throw new Error('City Bank rates could not be extracted from page.');
  }

  return {
    rate: {
      id: meta.id,
      name: meta.name,
      fullName: meta.fullName,
      shortCode: meta.shortCode,
      cardSettlementRate,
      cardRateBasis: 'Card Settlement Payment Rate',
      cashBuyRate,
      cashSellRate,
      ttCleanRate,
      effectiveDate: effectiveDate || targetIsoDate || getDhakaTodayIso(),
      notes: circularNo
        ? `City Bank FEX Circular ${circularNo}`
        : 'City Bank PLC daily foreign exchange schedule.',
      officialRateUrl: meta.officialRateUrl,
    },
    pdfUrl,
  };
}

async function getEblIndex(
  forceRefresh = false
): Promise<{ html?: string; items: ArchivePdfEntry[] }> {
  if (!forceRefresh && eblIndexCache && Date.now() < eblIndexCache.expiresAt) {
    return { items: eblIndexCache.items };
  }

  const meta = TARGET_BANKS[1];
  const html = await fetchTextSmart('https://ebl.com.bd/forexrate', meta.officialRateUrl);
  const items: ArchivePdfEntry[] = [];
  const seen = new Set<string>();

  for (const m of html.matchAll(/href=["']([^"']*Exchange_Rate_[^"']+\.pdf)["']/gi)) {
    const pdfUrl = new URL(m[1].replace(/^\.\//, ''), 'https://ebl.com.bd/').toString();
    if (seen.has(pdfUrl)) continue;
    seen.add(pdfUrl);

    const dateMatch = pdfUrl.match(/Exchange_Rate_(\d{1,2}_[A-Za-z]+_\d{4})/i);
    const isoDate = toIsoDateKey(dateMatch?.[1]);
    if (isoDate) {
      items.push({
        isoDate,
        pdfUrl,
        revised: /revised/i.test(pdfUrl),
      });
    }
  }

  eblIndexCache = {
    items,
    expiresAt: Date.now() + CACHE_TTL_MS,
  };

  return { html, items };
}

async function fetchEasternBankRate(
  targetIsoDate?: string,
  forceRefresh = false
): Promise<{ rate: BankRate; pdfUrl?: string } | null> {
  const meta = TARGET_BANKS[1];
  const { html, items } = await getEblIndex(forceRefresh);

  let pdfUrl: string | undefined;
  if (targetIsoDate) {
    const matches = items.filter((item) => item.isoDate === targetIsoDate);
    if (matches.length === 0) return null;
    pdfUrl = (matches.find((m) => m.revised) ?? matches[0]).pdfUrl;
  } else {
    pdfUrl = items[0]?.pdfUrl;
  }

  let cashBuyRate: number | null = null;
  let cashSellRate: number | null = null;
  let cardSettlementRate: number | null = null;
  let ttCleanRate: number | null = null;
  let effectiveDate = '';

  if (!targetIsoDate && html) {
    const cleanHtml = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ');
    const htmlUsd = cleanHtml.match(/USD\s+(\d+\.\d{2})\s+(\d+\.\d{2})/);
    if (htmlUsd) {
      ttCleanRate = parseNum(htmlUsd[1]);
      cardSettlementRate = parseNum(htmlUsd[2]);
    }
    const htmlCard = cleanHtml.match(/All Card Related Payment:\s*USD\s*1\s*=\s*(\d+\.\d{2})/i);
    if (htmlCard) {
      cardSettlementRate = parseNum(htmlCard[1]);
    }
    const htmlDate = cleanHtml.match(/As on\s+([0-9]{1,2}\s+[A-Za-z]+,\s+[0-9]{4})/i);
    if (htmlDate) effectiveDate = htmlDate[1];
  }

  if (pdfUrl) {
    const rows = await extractPdfRows(pdfUrl);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];

      const dateMatch = row.match(/Effective Date:\s*\|\s*(.+)$/i);
      if (dateMatch) effectiveDate = dateMatch[1].trim();

      if (/SPOT SELLING/i.test(row) && i + 1 < rows.length) {
        const spotRow = rows[i + 1];
        const spotMatch = spotRow.match(/(\d+\.\d+)\s*\|\s*(\d+\.\d+)\s*\|\s*USD\s*\|\s*(\d+\.\d+)/i);
        if (spotMatch && ttCleanRate === null) {
          ttCleanRate = parseNum(spotMatch[3]);
        }
      }

      if (/CASH FOREIGN CURRENCY/i.test(row)) {
        for (const nr of rows.slice(i + 1, i + 5)) {
          const cashMatch = nr.match(/(\d+\.\d+)\s*\|\s*USD\s*\|\s*(\d+\.\d+)/i);
          if (cashMatch) {
            cashSellRate = parseNum(cashMatch[1]);
            cashBuyRate = parseNum(cashMatch[2]);
          }
        }
      }

      if (/All Card Related Payment/i.test(row)) {
        for (const nr of rows.slice(i + 1, i + 5)) {
          const cardMatch = nr.match(/USD\s*\|\s*(\d+\.\d+)\s*\|\s*(\d+\.\d+)/i);
          if (cardMatch) {
            cardSettlementRate = parseNum(cardMatch[1]);
          }
        }
      }
    }
  }

  if (cardSettlementRate === null && cashBuyRate === null && cashSellRate === null) {
    if (targetIsoDate) return null;
    throw new Error('Eastern Bank rates could not be extracted from page.');
  }

  return {
    rate: {
      id: meta.id,
      name: meta.name,
      fullName: meta.fullName,
      shortCode: meta.shortCode,
      cardSettlementRate,
      cardRateBasis: 'All Card Related Payment Rate',
      cashBuyRate,
      cashSellRate,
      ttCleanRate,
      effectiveDate: effectiveDate || targetIsoDate || getDhakaTodayIso(),
      notes: 'Eastern Bank PLC daily foreign exchange schedule.',
      officialRateUrl: meta.officialRateUrl,
    },
    pdfUrl,
  };
}

async function fetchUcbBankRate(): Promise<{ rate: BankRate; pdfUrl?: string }> {
  const meta = TARGET_BANKS[2];
  const res = await fetchWithTimeout(meta.officialRateUrl);
  if (!res.ok) throw new Error(`UCB Bank page returned ${res.status}`);
  const html = await res.text();

  const pdfMatch = html.match(/href=["']([^"']*ucb-rate-sheet[^"']*\.pdf)["']/i);
  const pdfUrl = pdfMatch
    ? new URL(pdfMatch[1], 'https://www.ucb.com.bd/').toString()
    : undefined;

  let cashBuyRate: number | null = null;
  let cashSellRate: number | null = null;
  let cardSettlementRate: number | null = null;
  let ttCleanRate: number | null = null;
  let effectiveDate = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  let circularNo = '';

  if (pdfUrl) {
    const rows = await extractPdfRows(pdfUrl);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];

      const circMatch = row.match(/Exchange Rate Circular No:\s*([0-9/]+)\s*\|\s*(.+)$/i);
      if (circMatch) {
        circularNo = circMatch[1].trim();
        effectiveDate = circMatch[2].trim();
      }

      if (/TT\s*Doc/i.test(row) && /BC Selling/i.test(row)) {
        for (const nr of rows.slice(i + 1, i + 4)) {
          const ttMatch = nr.match(/^(\d+\.\d{2,4})\s*\|.*USD/i);
          if (ttMatch) {
            ttCleanRate = parseNum(ttMatch[1]);
            break;
          }
        }
      }

      if (/Cash Foreign Currency Rate/i.test(row)) {
        for (const nr of rows.slice(i + 1, i + 5)) {
          if (/^Selling\s*\|/i.test(nr)) {
            const m = nr.match(/^Selling\s*\|\s*(\d+\.\d+)/i);
            if (m) cashSellRate = parseNum(m[1]);
          }
          if (/^Buying\s*\|/i.test(nr)) {
            const m = nr.match(/^Buying\s*\|\s*(\d+\.\d+)/i);
            if (m) cashBuyRate = parseNum(m[1]);
          }
        }
      }

      if (/All Card Related Payment/i.test(row)) {
        for (const nr of rows.slice(i + 1, i + 5)) {
          const cardMatch = nr.match(/USD\s*\|\s*(\d+\.\d+)\s*\|\s*(\d+\.\d+)/i);
          if (cardMatch) {
            cardSettlementRate = parseNum(cardMatch[1]);
          }
        }
      }
    }
  }

  return {
    rate: {
      id: meta.id,
      name: meta.name,
      fullName: meta.fullName,
      shortCode: meta.shortCode,
      cardSettlementRate,
      cardRateBasis: 'All Card Related Payment Rate',
      cashBuyRate,
      cashSellRate,
      ttCleanRate,
      effectiveDate,
      notes: circularNo
        ? `UCB Circular ${circularNo}`
        : 'United Commercial Bank PLC daily indicative exchange rate circular.',
      officialRateUrl: meta.officialRateUrl,
    },
    pdfUrl,
  };
}

async function fetchBracBankRate(): Promise<{ rate: BankRate; pdfUrl?: string }> {
  const meta = TARGET_BANKS[3];

  let pdfUrl: string | undefined;
  let newestIso = '';

  for (const pageUrl of [
    'https://www.bracbank.com/en/page/money-exchange-rate',
    'https://www.bracbank.com/en/page/rates-money-market',
    'https://www.bracbank.com/treasury',
    'https://www.bracbank.com/en',
  ]) {
    try {
      const res = await fetchWithTimeout(pageUrl);
      if (!res.ok) continue;
      const html = await res.text();
      const matches = [
        ...html.matchAll(
          /https:\/\/[^"'\s\\<>]+\/uploads\/all\/Daily_Exchange_Rate[^"'\s\\<>]+\.pdf/gi
        ),
      ].map((m) => m[0]);

      for (const candidate of matches) {
        const dateMatch = candidate.match(
          /Daily_Exchange_Rate_as_on_(\d{1,2}_[A-Za-z]+_\d{4}|[A-Za-z]+_\d{1,2},?_\d{4})/i
        );
        const isoDate = toIsoDateKey(dateMatch?.[1]) ?? '';
        if (!pdfUrl || (isoDate && isoDate > newestIso)) {
          pdfUrl = candidate;
          if (isoDate) newestIso = isoDate;
        }
      }

      if (pdfUrl && newestIso >= '2026-01-01') {
        break;
      }
    } catch {
      // try next URL
    }
  }

  let cashBuyRate: number | null = null;
  let cashSellRate: number | null = null;
  let cardSettlementRate: number | null = null;
  let ttCleanRate: number | null = null;
  let effectiveDate = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  let slNumber = '';

  if (pdfUrl) {
    const rows = await extractPdfRows(pdfUrl);
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];

      const slMatch = row.match(/SL Number\s*\|\s*([0-9/]+)/i);
      if (slMatch) slNumber = slMatch[1].trim();

      const dateMatch = row.match(/Date\s*\|\s*([0-9]{1,2}-[A-Za-z]{3}-[0-9]{2,4})/i);
      if (dateMatch) effectiveDate = dateMatch[1].trim();

      if (/^USD\s*\|\s*\d+\.\d+/i.test(row) && /\|\s*USD$/i.test(row)) {
        const parts = row.split('|').map((s) => s.trim());
        const firstSell = parseNum(parts[1]);
        const nums = parts.map((p) => parseNum(p)).filter((n): n is number => n !== null);
        if (firstSell !== null) cashSellRate = firstSell;
        if (nums.length >= 2) {
          cashBuyRate = nums[nums.length - 1];
          ttCleanRate = nums[Math.min(3, nums.length - 1)];
        }
      }

      if (/Card Settlement Rate/i.test(row)) {
        for (const nr of rows.slice(i + 1, i + 4)) {
          if (/^\d+\.\d+\s*\|/.test(nr)) {
            const firstNum = nr.match(/^(\d+\.\d+)/);
            if (firstNum) cardSettlementRate = parseNum(firstNum[1]);
            break;
          }
        }
      }
    }
  }

  return {
    rate: {
      id: meta.id,
      name: meta.name,
      fullName: meta.fullName,
      shortCode: meta.shortCode,
      cardSettlementRate,
      cardRateBasis: 'Card Settlement Rate',
      cashBuyRate,
      cashSellRate,
      ttCleanRate,
      effectiveDate,
      notes: slNumber
        ? `BRAC Bank Dealing Room Sheet SL ${slNumber}`
        : 'BRAC Bank PLC Dealing Room daily exchange rate sheet.',
      officialRateUrl: meta.officialRateUrl,
    },
    pdfUrl,
  };
}

async function fetchMtbBankRate(): Promise<{ rate: BankRate; pdfUrl?: string }> {
  const meta = TARGET_BANKS[4];
  const res = await fetchWithTimeout(meta.officialRateUrl);
  if (!res.ok) throw new Error(`MTB Bank page returned ${res.status}`);
  const html = await res.text();

  const dateMatch = html.match(/class=["'][^"']*rev-rates-date[^"']*["'][^>]*>\s*([^<]+?)\s*</i);
  const effectiveDate =
    dateMatch?.[1]?.trim() ||
    new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });

  let ttCleanRate: number | null = null;
  let cardSettlementRate: number | null = null;
  let cashBuyRate: number | null = null;
  let cashSellRate: number | null = null;

  // Match the two tables published on MTB homepage: Buying (TT) / Selling (BC) and Cash Currency Buying / Selling
  const ttTableMatch = html.match(
    /Buying\s*\(TT\)[\s\S]*?Selling\s*\(BC\)[\s\S]*?<tr>\s*<td>\s*USD\s*<\/td>\s*<td>\s*([\d.]+)\s*<\/td>\s*<td>\s*([\d.]+)\s*<\/td>/i
  );
  if (ttTableMatch) {
    ttCleanRate = parseNum(ttTableMatch[1]);
    cardSettlementRate = parseNum(ttTableMatch[2]);
  }

  const cashTableMatch = html.match(
    /Cash Currency[\s\S]*?Buying[\s\S]*?Selling[\s\S]*?<tr>\s*<td>\s*USD\s*<\/td>\s*<td>\s*([\d.]+)\s*<\/td>\s*<td>\s*([\d.]+)\s*<\/td>/i
  );
  if (cashTableMatch) {
    cashBuyRate = parseNum(cashTableMatch[1]);
    cashSellRate = parseNum(cashTableMatch[2]);
  }

  if (cardSettlementRate === null && cashSellRate !== null) {
    cardSettlementRate = cashSellRate;
  }

  return {
    rate: {
      id: meta.id,
      name: meta.name,
      fullName: meta.fullName,
      shortCode: meta.shortCode,
      cardSettlementRate,
      cardRateBasis: 'BC Selling Rate',
      cashBuyRate,
      cashSellRate,
      ttCleanRate,
      effectiveDate,
      notes: 'Mutual Trust Bank PLC daily published BC selling and cash rates.',
      officialRateUrl: meta.officialRateUrl,
    },
    pdfUrl: meta.officialRateUrl,
  };
}

async function getPrimeIndex(forceRefresh = false): Promise<ArchivePdfEntry[]> {
  if (!forceRefresh && primeIndexCache && Date.now() < primeIndexCache.expiresAt) {
    return primeIndexCache.items;
  }

  const meta = TARGET_BANKS[5];
  let html = '';

  try {
    const res = await fetchWithTimeout(meta.officialRateUrl, 12000, {
      'User-Agent': 'curl/8.5.0',
      Accept: '*/*',
    });
    if (res.ok) {
      const text = await res.text();
      if (!/\/TSPD\/|bobcmn|failureConfig|One moment, please\.\.\./i.test(text)) {
        html = text;
      }
    }
  } catch {
    // fallback to curl below
  }

  if (!html) {
    const { stdout } = await execFileAsync(
      'curl',
      ['-sSL', '--http1.1', '-m', '15', meta.officialRateUrl],
      { maxBuffer: 4 * 1024 * 1024 }
    );
    if (/\/TSPD\/|bobcmn|failureConfig|One moment, please\.\.\./i.test(stdout)) {
      throw new Error('Prime Bank page blocked by bot challenge');
    }
    html = stdout;
  }

  const items: ArchivePdfEntry[] = [];
  const seen = new Set<string>();

  for (const m of html.matchAll(/href=["']([^"']*assets\/foreign-exchange\/[^"']+\.pdf)["']/gi)) {
    const rawPdfPath = m[1].replace(/ /g, '%20');
    const pdfUrl = new URL(rawPdfPath, 'https://www.primebank.com.bd/').toString();
    if (seen.has(pdfUrl)) continue;
    seen.add(pdfUrl);

    const decoded = decodeURIComponent(pdfUrl);
    const dateMatch = decoded.match(/Rate Sheet\s+(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i);
    const isoDate = toIsoDateKey(dateMatch?.[1]);
    if (isoDate) {
      items.push({
        isoDate,
        pdfUrl,
        revised: /revised/i.test(decoded),
      });
    }
  }

  items.sort((a, b) => {
    const cmp = b.isoDate.localeCompare(a.isoDate);
    if (cmp !== 0) return cmp;
    return Number(Boolean(b.revised)) - Number(Boolean(a.revised));
  });

  if (items.length === 0) {
    throw new Error('Prime Bank rate sheet PDF links not found');
  }

  primeIndexCache = {
    items,
    expiresAt: Date.now() + CACHE_TTL_MS,
  };
  return items;
}

async function fetchPrimeBankRate(
  targetIsoDate?: string,
  forceRefresh = false
): Promise<{ rate: BankRate; pdfUrl?: string } | null> {
  const meta = TARGET_BANKS[5];
  const items = await getPrimeIndex(forceRefresh);

  let pdfUrl: string | undefined;
  if (targetIsoDate) {
    const matches = items.filter((item) => item.isoDate === targetIsoDate);
    if (matches.length === 0) return null;
    pdfUrl = (matches.find((m) => m.revised) ?? matches[0]).pdfUrl;
  } else {
    pdfUrl = items[0]?.pdfUrl;
  }

  let cashBuyRate: number | null = null;
  let cashSellRate: number | null = null;
  let cardSettlementRate: number | null = null;
  let ttCleanRate: number | null = null;
  let effectiveDate = targetIsoDate ? normalizeDateLabel(targetIsoDate) : normalizeDateLabel(getDhakaTodayIso());
  let circularNo = '';

  if (pdfUrl) {
    let rows: string[];
    try {
      rows = await extractPdfRows(pdfUrl);
    } catch {
      const pdfRes = await execFileAsync(
        'curl',
        ['-sSL', '--http1.1', '-m', '25', pdfUrl],
        { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 }
      );
      rows = await extractPdfRowsFromBuffer(new Uint8Array(pdfRes.stdout));
    }
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];

      const circMatch = row.match(
        /EXCHANGE RATE CIRCULAR NO:\s*([0-9/]+)\s*\|\s*Value Date:\s*\|\s*(.+)$/i
      );
      if (circMatch) {
        circularNo = circMatch[1].trim();
        effectiveDate = circMatch[2].trim();
      }

      // Main USD row: 125.8500 | 125.8500 | USD | 124.8500 | ...
      if (/\|\s*USD\s*\|/.test(row) && /^\d+\.\d{2,4}\s*\|/.test(row)) {
        const parts = row.split('|').map((s) => s.trim());
        const usdIdx = parts.findIndex((p) => p === 'USD');
        if (usdIdx > 0) {
          const bcSelling = parseNum(parts[0]);
          const ttClean = parseNum(parts[usdIdx + 1]);
          if (bcSelling !== null) cardSettlementRate = bcSelling;
          if (ttClean !== null) ttCleanRate = ttClean;
        }
      }

      if (/CASH FOREIGN CURRENCY/i.test(row)) {
        for (const nr of rows.slice(i + 1, i + 5)) {
          const cashMatch = nr.match(/(\d+\.\d+)\s*\|\s*USD\s*\|\s*(\d+\.\d+)/i);
          if (cashMatch) {
            cashSellRate = parseNum(cashMatch[1]);
            cashBuyRate = parseNum(cashMatch[2]);
          }
        }
      }

      // Cross-check card settlement row: RATE | 125.8500 | ...
      if (/^RATE\s*\|\s*\d+\.\d+/i.test(row) && i > 0 && /USD/i.test(rows[i - 1])) {
        const m = row.match(/^RATE\s*\|\s*(\d+\.\d+)/i);
        if (m && cardSettlementRate === null) {
          cardSettlementRate = parseNum(m[1]);
        }
      }
    }
  }

  if (targetIsoDate && cardSettlementRate === null && cashBuyRate === null && cashSellRate === null) {
    return null;
  }

  return {
    rate: {
      id: meta.id,
      name: meta.name,
      fullName: meta.fullName,
      shortCode: meta.shortCode,
      cardSettlementRate,
      cardRateBasis: 'Credit Card / BC Selling Rate',
      cashBuyRate,
      cashSellRate,
      ttCleanRate,
      effectiveDate,
      notes: circularNo
        ? `Prime Bank Circular ${circularNo}`
        : 'Prime Bank PLC daily foreign exchange circular.',
      officialRateUrl: meta.officialRateUrl,
    },
    pdfUrl,
  };
}

async function fetchFallbackWithGemini(missingBanks: BankMeta[]): Promise<BankRate[]> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || missingBanks.length === 0) return [];

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const bankList = missingBanks.map((b) => b.fullName).join(', ');
  const searchRes = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Find today's USD to BDT card settlement rate, cash buy rate, and cash sell rate for: ${bankList} in Bangladesh.`,
    config: { tools: [{ googleSearch: {} }] },
  });

  const structured = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Extract USD/BDT rates into JSON from:\n${searchRes.text ?? ''}`,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          banks: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                cardSettlementRate: { type: Type.NUMBER, nullable: true },
                cashBuyRate: { type: Type.NUMBER, nullable: true },
                cashSellRate: { type: Type.NUMBER, nullable: true },
                ttCleanRate: { type: Type.NUMBER, nullable: true },
                effectiveDate: { type: Type.STRING },
                notes: { type: Type.STRING },
              },
              required: ['id', 'effectiveDate', 'notes'],
            },
          },
        },
        required: ['banks'],
      },
    },
  });

  const parsed = JSON.parse((structured.text ?? '{}').trim()) as {
    banks?: Array<Partial<BankRate> & { id: string }>;
  };

  return (parsed.banks ?? []).map((b) => {
    const meta = missingBanks.find((m) => m.id === b.id) ?? missingBanks[0];
    return {
      id: meta.id,
      name: meta.name,
      fullName: meta.fullName,
      shortCode: meta.shortCode,
      cardSettlementRate: parseNum(String(b.cardSettlementRate ?? '')),
      cardRateBasis: 'Card Settlement / BC Selling',
      cashBuyRate: parseNum(String(b.cashBuyRate ?? '')),
      cashSellRate: parseNum(String(b.cashSellRate ?? '')),
      ttCleanRate: parseNum(String(b.ttCleanRate ?? '')),
      effectiveDate: b.effectiveDate || new Date().toISOString().slice(0, 10),
      notes: b.notes || 'Retrieved via web search grounding.',
      officialRateUrl: meta.officialRateUrl,
    };
  });
}

async function fetchLiveUsdRates(forceRefresh = false): Promise<RatesResponse> {
  const results = await Promise.allSettled([
    fetchCityBankRate(undefined, forceRefresh),
    fetchEasternBankRate(undefined, forceRefresh),
    fetchUcbBankRate(),
    fetchBracBankRate(),
    fetchMtbBankRate(),
    fetchPrimeBankRate(undefined, forceRefresh),
  ]);

  const banks: BankRate[] = [];
  const sources: GroundingSource[] = [];
  const missingMetas: BankMeta[] = [];
  const archiveEntries: Array<{ rate: BankRate; source?: GroundingSource }> = [];

  results.forEach((result, idx) => {
    const meta = TARGET_BANKS[idx];
    if (result.status === 'fulfilled' && result.value) {
      const { rate, pdfUrl } = result.value;
      const normalizedDate = normalizeDateLabel(rate.effectiveDate);
      const normalizedRate: BankRate = {
        ...rate,
        effectiveDate: normalizedDate,
      };
      banks.push(normalizedRate);
      let sourceObj: GroundingSource | undefined;
      if (pdfUrl) {
        sourceObj = {
          title: `${meta.name} (${normalizedDate})`,
          uri: pdfUrl,
        };
        sources.push(sourceObj);
      }
      archiveEntries.push({ rate: normalizedRate, source: sourceObj });
    } else {
      console.warn(
        `Direct scrape failed for ${meta.name}:`,
        result.status === 'rejected' ? result.reason : 'Empty result'
      );
      missingMetas.push(meta);
    }
  });

  // Persist freshly scraped rates into daily history store
  archiveRatesToHistory(archiveEntries);

  // Load last-known-good per-bank records so transient WAF blocks never blank out valid rates
  let previousBankMap = new Map<BankId, BankRate>();
  let previousSourceMap = new Map<string, GroundingSource>();
  try {
    if (fs.existsSync(LAST_GOOD_CACHE_PATH)) {
      const saved = JSON.parse(fs.readFileSync(LAST_GOOD_CACHE_PATH, 'utf8')) as {
        banks?: BankRate[];
        sources?: GroundingSource[];
      };
      for (const b of saved.banks ?? []) {
        if (b.cardSettlementRate !== null || b.cashBuyRate !== null || b.cashSellRate !== null) {
          previousBankMap.set(b.id, {
            ...b,
            effectiveDate: normalizeDateLabel(b.effectiveDate),
          });
        }
      }
      for (const s of saved.sources ?? []) {
        previousSourceMap.set(s.title.split(' (')[0], s);
      }
    }
  } catch {
    // ignore corrupt temp cache
  }

  if (missingMetas.length > 0) {
    try {
      const fallbackRates = await fetchFallbackWithGemini(missingMetas);
      banks.push(
        ...fallbackRates.map((r) => ({
          ...r,
          effectiveDate: normalizeDateLabel(r.effectiveDate),
        }))
      );
    } catch (err) {
      console.error('Gemini fallback failed for missing banks:', err);
    }
  }

  const orderedBanks = TARGET_BANKS.map((meta) => {
    const fresh = banks.find((b) => b.id === meta.id);
    if (
      fresh &&
      (fresh.cardSettlementRate !== null ||
        fresh.cashBuyRate !== null ||
        fresh.cashSellRate !== null)
    ) {
      return fresh;
    }

    const prev = previousBankMap.get(meta.id);
    if (prev) {
      const prevSrc = previousSourceMap.get(meta.name);
      if (prevSrc && !sources.some((s) => s.uri === prevSrc.uri)) {
        sources.push(prevSrc);
      }
      return prev;
    }

    return {
      id: meta.id,
      name: meta.name,
      fullName: meta.fullName,
      shortCode: meta.shortCode,
      cardSettlementRate: null,
      cardRateBasis: 'Unavailable',
      cashBuyRate: null,
      cashSellRate: null,
      ttCleanRate: null,
      effectiveDate: 'Unavailable',
      notes: 'Official rate sheet could not be parsed at this time.',
      officialRateUrl: meta.officialRateUrl,
    };
  });

  try {
    fs.writeFileSync(
      LAST_GOOD_CACHE_PATH,
      JSON.stringify({ banks: orderedBanks, sources }),
      'utf8'
    );
  } catch {
    // ignore cache write issues
  }

  const primaryDate =
    orderedBanks.find((b) => b.effectiveDate && b.effectiveDate !== 'Unavailable')
      ?.effectiveDate ?? normalizeDateLabel(getDhakaTodayIso());

  return {
    fetchedAt: new Date().toISOString(),
    rateDateLabel: primaryDate,
    availableDates: getAvailableDatesSorted(),
    currencyPair: 'USD/BDT',
    banks: orderedBanks,
    sources,
    cached: false,
    summaryNote:
      'Rates are parsed directly from each bank’s latest official daily exchange rate schedule.',
  };
}

async function fetchRatesForDate(
  targetIsoDate: string,
  forceRefresh = false
): Promise<RatesResponse> {
  const store = getHistoryStore();

  // Warm today's live archive if the user selects today (or if index caches haven't loaded yet)
  const needsLiveWarm =
    !cachedRates ||
    forceRefresh ||
    (targetIsoDate === getDhakaTodayIso() &&
      Object.keys(store.byDate[targetIsoDate]?.banks ?? {}).length < TARGET_BANKS.length);

  if (needsLiveWarm && targetIsoDate === getDhakaTodayIso()) {
    const liveData = await fetchLiveUsdRates(forceRefresh);
    cachedRates = {
      data: liveData,
      expiresAt: Date.now() + CACHE_TTL_MS,
    };
  }

  const existingDay = store.byDate[targetIsoDate];
  const dayBanks: Partial<Record<BankId, BankRate>> = { ...(existingDay?.banks ?? {}) };
  const daySources: Partial<Record<BankId, GroundingSource>> = { ...(existingDay?.sources ?? {}) };

  const archiveTasks: Array<{
    bankId: BankId;
    run: () => Promise<{ rate: BankRate; pdfUrl?: string } | null>;
  }> = [];

  if (forceRefresh || !dayBanks['city-bank']) {
    archiveTasks.push({
      bankId: 'city-bank',
      run: () => fetchCityBankRate(targetIsoDate, forceRefresh),
    });
  }
  if (forceRefresh || !dayBanks['eastern-bank']) {
    archiveTasks.push({
      bankId: 'eastern-bank',
      run: () => fetchEasternBankRate(targetIsoDate, forceRefresh),
    });
  }
  if (forceRefresh || !dayBanks['prime-bank']) {
    archiveTasks.push({
      bankId: 'prime-bank',
      run: () => fetchPrimeBankRate(targetIsoDate, forceRefresh),
    });
  }

  if (archiveTasks.length > 0) {
    const settled = await Promise.allSettled(archiveTasks.map((t) => t.run()));
    const toArchive: Array<{ rate: BankRate; source?: GroundingSource }> = [];

    settled.forEach((res, idx) => {
      const bankId = archiveTasks[idx].bankId;
      if (res.status === 'fulfilled' && res.value) {
        const { rate, pdfUrl } = res.value;
        const normalizedDate = normalizeDateLabel(rate.effectiveDate);
        const normalizedRate: BankRate = {
          ...rate,
          effectiveDate: normalizedDate,
        };
        dayBanks[bankId] = normalizedRate;
        const sourceObj = pdfUrl
          ? { title: `${normalizedRate.name} (${normalizedDate})`, uri: pdfUrl }
          : undefined;
        if (sourceObj) {
          daySources[bankId] = sourceObj;
        }
        toArchive.push({ rate: normalizedRate, source: sourceObj });
      }
    });

    if (toArchive.length > 0) {
      archiveRatesToHistory(toArchive);
    }
  }

  const targetDateLabel = normalizeDateLabel(targetIsoDate);
  const sources: GroundingSource[] = [];

  const orderedBanks: BankRate[] = TARGET_BANKS.map((meta) => {
    const found = dayBanks[meta.id];
    if (
      found &&
      (found.cardSettlementRate !== null ||
        found.cashBuyRate !== null ||
        found.cashSellRate !== null)
    ) {
      const src = daySources[meta.id];
      if (src && !sources.some((s) => s.uri === src.uri)) {
        sources.push(src);
      }
      return {
        ...found,
        effectiveDate: normalizeDateLabel(found.effectiveDate),
      };
    }

    const supportsArchive =
      meta.id === 'city-bank' || meta.id === 'eastern-bank' || meta.id === 'prime-bank';

    return {
      id: meta.id,
      name: meta.name,
      fullName: meta.fullName,
      shortCode: meta.shortCode,
      cardSettlementRate: null,
      cardRateBasis: 'Not published',
      cashBuyRate: null,
      cashSellRate: null,
      ttCleanRate: null,
      effectiveDate: 'Not published',
      notes: supportsArchive
        ? `No official circular published for ${targetDateLabel}.`
        : 'Historical archive is not published by this bank.',
      officialRateUrl: meta.officialRateUrl,
    };
  });

  return {
    fetchedAt: new Date().toISOString(),
    rateDateLabel: targetDateLabel,
    requestedDate: targetIsoDate,
    availableDates: getAvailableDatesSorted(),
    currencyPair: 'USD/BDT',
    banks: orderedBanks,
    sources,
    cached: false,
    summaryNote: `Historical exchange rate sheets for ${targetDateLabel}.`,
  };
}

async function fetchCardNetworkRates(
  network: CardNetwork
): Promise<NetworkFxSnapshot | null> {
  try {
    const url = `https://raw.githubusercontent.com/cary17/daily-exchange-rates/data/latest/${network}.json`;
    const res = await fetchWithTimeout(url, 8000);
    if (!res.ok) return null;

    const payload = (await res.json()) as {
      curDate?: string;
      exchangeRateJson?: Array<{
        baseCur?: string;
        transCur?: string;
        rateData?: number;
      }>;
    };

    const rates: Record<string, number> = { USD: 1 };
    for (const entry of payload.exchangeRateJson ?? []) {
      if (
        entry.baseCur === 'USD' &&
        typeof entry.transCur === 'string' &&
        typeof entry.rateData === 'number' &&
        Number.isFinite(entry.rateData) &&
        entry.rateData > 0
      ) {
        const code = entry.transCur.toUpperCase();
        // rateData is USD per 1 transCur; convert to transCur per 1 USD
        rates[code] = 1 / entry.rateData;
      }
    }

    if (Object.keys(rates).length <= 5) return null;

    const providerLabel =
      network === 'mastercard'
        ? 'Mastercard Daily Rates'
        : network === 'visa'
          ? 'Visa Daily Rates'
          : 'UnionPay Daily Rates';

    return {
      network,
      rateDate: payload.curDate || getDhakaTodayIso(),
      provider: providerLabel,
      rates,
    };
  } catch (err) {
    console.warn(`Failed to fetch ${network} network FX rates:`, err);
    return null;
  }
}

async function fetchBaselineMarketFxRates(): Promise<FxRatesResponse> {
  const sanitizeRates = (raw: Record<string, unknown>): Record<string, number> => {
    const clean: Record<string, number> = { USD: 1 };
    for (const [code, val] of Object.entries(raw)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        clean[code.toUpperCase()] = val;
      }
    }
    return clean;
  };

  try {
    const res = await fetchWithTimeout('https://open.er-api.com/v6/latest/USD', 8000);
    if (res.ok) {
      const json = (await res.json()) as {
        result?: string;
        time_last_update_utc?: string;
        conversion_rates?: Record<string, unknown>;
      };
      if (json.conversion_rates && Object.keys(json.conversion_rates).length > 5) {
        return {
          base: 'USD',
          updatedAt: json.time_last_update_utc
            ? new Date(json.time_last_update_utc).toISOString()
            : new Date().toISOString(),
          provider: 'ExchangeRate-API',
          rates: sanitizeRates(json.conversion_rates),
          cached: false,
        };
      }
    }
  } catch (err) {
    console.warn('Primary FX API (open.er-api.com) failed, trying currency-api CDN:', err);
  }

  try {
    const secondaryRes = await fetchWithTimeout(
      'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
      8000
    );
    if (secondaryRes.ok) {
      const secondaryJson = (await secondaryRes.json()) as {
        date?: string;
        usd?: Record<string, unknown>;
      };
      if (secondaryJson.usd && Object.keys(secondaryJson.usd).length > 5) {
        return {
          base: 'USD',
          updatedAt: secondaryJson.date
            ? new Date(`${secondaryJson.date}T00:00:00Z`).toISOString()
            : new Date().toISOString(),
          provider: 'Currency-API (CDN)',
          rates: sanitizeRates(secondaryJson.usd),
          cached: false,
        };
      }
    }
  } catch (err) {
    console.warn('Secondary FX API (currency-api CDN) failed, trying Frankfurter:', err);
  }

  const fallbackRes = await fetchWithTimeout('https://api.frankfurter.app/latest?from=USD', 8000);
  if (!fallbackRes.ok) {
    throw new Error(`FX rates service returned ${fallbackRes.status}`);
  }
  const fallbackJson = (await fallbackRes.json()) as {
    date?: string;
    rates?: Record<string, unknown>;
  };
  if (!fallbackJson.rates || Object.keys(fallbackJson.rates).length === 0) {
    throw new Error('FX rates payload was empty.');
  }

  return {
    base: 'USD',
    updatedAt: fallbackJson.date
      ? new Date(`${fallbackJson.date}T00:00:00Z`).toISOString()
      : new Date().toISOString(),
    provider: 'Frankfurter (ECB)',
    rates: sanitizeRates(fallbackJson.rates),
    cached: false,
  };
}

async function fetchLiveMarketFxRates(): Promise<FxRatesResponse> {
  const [baselineRes, mastercardRes, visaRes, unionpayRes] = await Promise.allSettled([
    fetchBaselineMarketFxRates(),
    fetchCardNetworkRates('mastercard'),
    fetchCardNetworkRates('visa'),
    fetchCardNetworkRates('unionpay'),
  ]);

  const networks: FxRatesResponse['networks'] = {};
  if (mastercardRes.status === 'fulfilled' && mastercardRes.value) {
    networks.mastercard = mastercardRes.value;
  }
  if (visaRes.status === 'fulfilled' && visaRes.value) {
    networks.visa = visaRes.value;
  }
  if (unionpayRes.status === 'fulfilled' && unionpayRes.value) {
    networks.unionpay = unionpayRes.value;
  }

  if (baselineRes.status === 'fulfilled') {
    return {
      ...baselineRes.value,
      networks,
    };
  }

  const fallbackNet = networks.mastercard ?? networks.visa ?? networks.unionpay;
  if (fallbackNet) {
    return {
      base: 'USD',
      updatedAt: new Date(`${fallbackNet.rateDate}T00:00:00Z`).toISOString(),
      provider: fallbackNet.provider,
      rates: fallbackNet.rates,
      networks,
      cached: false,
    };
  }

  throw baselineRes.reason instanceof Error
    ? baselineRes.reason
    : new Error('Unable to retrieve live FX rates.');
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: new Date().toISOString() });
  });

  app.get('/api/fx-rates', async (req, res) => {
    const forceRefresh = req.query.refresh === 'true';

    if (!forceRefresh && cachedFxRates && Date.now() < cachedFxRates.expiresAt) {
      res.json({ ...cachedFxRates.data, cached: true });
      return;
    }

    try {
      if (!inFlightFxPromise || forceRefresh) {
        inFlightFxPromise = fetchLiveMarketFxRates().finally(() => {
          inFlightFxPromise = null;
        });
      }

      const freshFx = await inFlightFxPromise;
      cachedFxRates = {
        data: freshFx,
        expiresAt: Date.now() + CACHE_TTL_MS,
      };
      res.json(freshFx);
    } catch (err) {
      if (cachedFxRates) {
        res.json({ ...cachedFxRates.data, cached: true });
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Failed to retrieve live market FX rates.';
      console.error('Error fetching market FX rates:', err);
      res.status(502).json({ error: message });
    }
  });

  app.get('/api/rates', async (req, res) => {
    const forceRefresh = req.query.refresh === 'true';
    const rawDate = typeof req.query.date === 'string' ? req.query.date.trim() : '';

    if (rawDate) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
        res.status(400).json({ error: 'Invalid date parameter. Expected YYYY-MM-DD.' });
        return;
      }

      const cachedDay = historicalCache.get(rawDate);
      if (!forceRefresh && cachedDay && Date.now() < cachedDay.expiresAt) {
        res.json({
          ...cachedDay.data,
          availableDates: getAvailableDatesSorted(),
          cached: true,
        });
        return;
      }

      try {
        let promise = inFlightHistorical.get(rawDate);
        if (!promise || forceRefresh) {
          promise = fetchRatesForDate(rawDate, forceRefresh).finally(() => {
            inFlightHistorical.delete(rawDate);
          });
          inFlightHistorical.set(rawDate, promise);
        }

        const dayRates = await promise;
        historicalCache.set(rawDate, {
          data: dayRates,
          expiresAt: Date.now() + CACHE_TTL_MS,
        });
        res.json(dayRates);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : `Failed to retrieve USD exchange rates for ${rawDate}.`;
        console.error(`Error fetching USD/BDT rates for ${rawDate}:`, err);
        res.status(502).json({ error: message });
      }
      return;
    }

    if (!forceRefresh && cachedRates && Date.now() < cachedRates.expiresAt) {
      res.json({
        ...cachedRates.data,
        availableDates: getAvailableDatesSorted(),
        cached: true,
      });
      return;
    }

    try {
      if (!inFlightPromise || forceRefresh) {
        inFlightPromise = fetchLiveUsdRates(forceRefresh).finally(() => {
          inFlightPromise = null;
        });
      }

      const freshRates = await inFlightPromise;
      cachedRates = {
        data: freshRates,
        expiresAt: Date.now() + CACHE_TTL_MS,
      };
      res.json(freshRates);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to retrieve live USD exchange rates.';
      console.error('Error fetching USD/BDT rates:', err);
      res.status(502).json({ error: message });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TakaFX server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
