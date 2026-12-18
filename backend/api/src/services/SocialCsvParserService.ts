import path from 'node:path';
import { parse as parseCsvSync } from 'csv-parse/sync';
import yauzl from 'yauzl';
import { AppError } from '../errors/AppError.js';

export const INSTAGRAM_TARGET_ACCOUNT_ID = '17841475183576332';
export const INSTAGRAM_TARGET_USERNAME = 'savelixhospital1826';

export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024; // 3 MB
export const MAX_ZIP_ENTRIES = 10;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 10 * 1024 * 1024; // 10 MB

const INSTAGRAM_EXPECTED_HEADERS = [
  'Post ID',
  'Account ID',
  'Account username',
  'Account name',
  'Description',
  'Duration (sec)',
  'Publish time',
  'Permalink',
  'Post type',
  'Data comment',
  'Date',
  'Views',
  'Reach',
  'Likes',
  'Shares',
  'Follows',
  'Comments',
  'Saves'
] as const;

const YOUTUBE_TOTALS_HEADERS = ['Date', 'Views'] as const;

const YOUTUBE_TABLE_HEADERS = [
  'Content',
  'Video title',
  'Video publish time',
  'Duration',
  'Views',
  'Watch time (hours)',
  'Subscribers',
  'Thumbnail impressions',
  'Thumbnail click-through rate (%)'
] as const;

const YOUTUBE_CHART_HEADERS = [
  'Date',
  'Content',
  'Video title',
  'Video publish time',
  'Duration',
  'Views'
] as const;

export interface ParsedInstagramPost {
  postId: string;
  accountId: string;
  accountUsername: string;
  accountName: string;
  description: string;
  durationSec: number;
  publishTime: string;
  permalink: string;
  postType: string;
  views: number;
  reach: number;
  likes: number;
  shares: number;
  follows: number;
  comments: number;
  saves: number;
}

export interface ParsedInstagramExport {
  snapshotDate: string;
  reportingPeriodStart: string | null;
  reportingPeriodEnd: string | null;
  rowsTotal: number;
  rowsImported: number;
  rowsIgnored: number;
  ignoredAccountIds: string[];
  posts: ParsedInstagramPost[];
  warnings: string[];
}

export interface ParsedYouTubeDailyView {
  date: string;
  views: number;
}

export interface ParsedYouTubePeriodTotal {
  views: number;
  watchTimeHours: number;
  subscribers: number;
  thumbnailImpressions: number;
  thumbnailCtrPct: number;
}

export interface ParsedYouTubeVideoSummary extends ParsedYouTubePeriodTotal {
  videoId: string;
  videoTitle: string;
  videoPublishTime: string;
  duration: string;
}

export interface ParsedYouTubeVideoDailyView {
  date: string;
  videoId: string;
  videoTitle: string;
  videoPublishTime: string;
  duration: string;
  views: number;
}

export interface ParsedYouTubeExport {
  reportingPeriodStart: string | null;
  reportingPeriodEnd: string | null;
  dailyDataStart: string | null;
  dailyDataEnd: string | null;
  rowsTotal: number;
  rowsImported: number;
  dailyViews: ParsedYouTubeDailyView[];
  periodTotal: ParsedYouTubePeriodTotal | null;
  videos: ParsedYouTubeVideoSummary[];
  videoDailyViews: ParsedYouTubeVideoDailyView[];
  zipEntriesProcessed: string[];
  warnings: string[];
}

function assertExactHeaders(actual: string[], expected: readonly string[], fileLabel: string): void {
  if (
    actual.length !== expected.length ||
    expected.some((col, idx) => actual[idx]?.trim() !== col)
  ) {
    throw new AppError(
      `Invalid CSV headers in ${fileLabel}. Expected columns: [${expected.join(', ')}].`,
      400,
      'INVALID_CSV_HEADERS'
    );
  }
}

function parseCsvRows(buffer: Buffer, expectedHeaders: readonly string[], fileLabel: string): Record<string, string>[] {
  const text = buffer.toString('utf8');
  if (text.includes('\uFFFD')) {
    throw new AppError(`File ${fileLabel} is not valid UTF-8 text.`, 400, 'INVALID_FILE_ENCODING');
  }

  let matrix: string[][];
  try {
    matrix = parseCsvSync(text, {
      bom: true,
      skip_empty_lines: true,
      relax_column_count: false
    }) as string[][];
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Malformed CSV syntax';
    throw new AppError(`Failed to parse CSV in ${fileLabel}: ${msg}`, 400, 'INVALID_CSV_SYNTAX');
  }

  if (matrix.length === 0) {
    throw new AppError(`CSV file ${fileLabel} is empty.`, 400, 'EMPTY_CSV_FILE');
  }

  const headers = matrix[0].map((h) => h.trim());
  assertExactHeaders(headers, expectedHeaders, fileLabel);

  const records: Record<string, string>[] = [];
  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i];
    const record: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      record[headers[c]] = row[c] ?? '';
    }
    records.push(record);
  }
  return records;
}

function parseNonNegativeInt(raw: string, fieldName: string, rowLabel: string): number {
  const trimmed = (raw ?? '').trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new AppError(
      `Invalid integer value for '${fieldName}' at ${rowLabel}: '${trimmed}'.`,
      400,
      'INVALID_METRIC_VALUE'
    );
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new AppError(
      `Out-of-range integer value for '${fieldName}' at ${rowLabel}.`,
      400,
      'INVALID_METRIC_VALUE'
    );
  }
  return value;
}

function parseNonNegativeNumber(raw: string, fieldName: string, rowLabel: string): number {
  const trimmed = (raw ?? '').trim();
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) {
    throw new AppError(
      `Invalid numeric value for '${fieldName}' at ${rowLabel}: '${trimmed}'.`,
      400,
      'INVALID_METRIC_VALUE'
    );
  }
  const value = Number(trimmed);
  if (!Number.isFinite(value) || value < 0) {
    throw new AppError(
      `Out-of-range numeric value for '${fieldName}' at ${rowLabel}.`,
      400,
      'INVALID_METRIC_VALUE'
    );
  }
  return value;
}

function assertValidIsoDate(raw: string, fieldName: string, rowLabel: string): string {
  const trimmed = (raw ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new AppError(
      `Invalid date format for '${fieldName}' at ${rowLabel}. Expected YYYY-MM-DD, received '${trimmed}'.`,
      400,
      'INVALID_DATE_FORMAT'
    );
  }
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new AppError(`Invalid calendar date '${trimmed}' at ${rowLabel}.`, 400, 'INVALID_DATE_FORMAT');
  }
  return trimmed;
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizePublishTime(raw: string, rowLabel: string): string {
  const trimmed = (raw ?? '').trim();
  const match = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/);
  if (!match) {
    throw new AppError(
      `Invalid Publish time '${trimmed}' at ${rowLabel}. Expected MM/DD/YYYY HH:mm.`,
      400,
      'INVALID_DATE_FORMAT'
    );
  }
  const [, mm, dd, yyyy, hh, min] = match;
  assertValidIsoDate(`${yyyy}-${mm}-${dd}`, 'Publish time', rowLabel);
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

const MONTH_MAP: Record<string, string> = {
  Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06',
  Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12'
};

function extractInstagramFilenameRange(fileName: string): { start: string | null; end: string | null } {
  const decoded = safeDecodeName(fileName);
  const match = decoded.match(/([A-Z][a-z]{2})-(\d{2})-(\d{4})_([A-Z][a-z]{2})-(\d{2})-(\d{4})/);
  if (!match) {
    return { start: null, end: null };
  }
  const m1 = MONTH_MAP[match[1]];
  const m2 = MONTH_MAP[match[4]];
  if (!m1 || !m2) {
    return { start: null, end: null };
  }
  const start = `${match[3]}-${m1}-${match[2]}`;
  const end = `${match[6]}-${m2}-${match[5]}`;
  try {
    return {
      start: assertValidIsoDate(start, 'filename start', fileName),
      end: assertValidIsoDate(end, 'filename end', fileName)
    };
  } catch {
    return { start: null, end: null };
  }
}

function extractYouTubeFilenameRange(fileName: string): { start: string | null; end: string | null } {
  const decoded = safeDecodeName(fileName);
  const match = decoded.match(/(\d{4}-\d{2}-\d{2})_(\d{4}-\d{2}-\d{2})/);
  if (!match) {
    return { start: null, end: null };
  }
  try {
    const start = assertValidIsoDate(match[1], 'ZIP filename start', fileName);
    const end = assertValidIsoDate(match[2], 'ZIP filename end', fileName);
    if (start > end) {
      return { start: null, end: null };
    }
    return { start, end };
  } catch {
    return { start: null, end: null };
  }
}

function safeDecodeName(name: string): string {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

async function extractZipEntries(zipBuffer: Buffer): Promise<Map<string, Buffer>> {
  if (zipBuffer.length < 4 || zipBuffer.readUInt32LE(0) !== 0x04034b50) {
    throw new AppError('Uploaded file is not a valid ZIP archive.', 400, 'INVALID_FILE_TYPE');
  }

  return new Promise<Map<string, Buffer>>((resolve, reject) => {
    yauzl.fromBuffer(zipBuffer, { lazyEntries: true }, (openErr, zipfile) => {
      if (openErr || !zipfile) {
        reject(new AppError('Unable to read YouTube ZIP archive.', 400, 'INVALID_ZIP_ARCHIVE'));
        return;
      }

      const entries = new Map<string, Buffer>();
      let entryCount = 0;
      let totalUncompressedBytes = 0;
      let settled = false;

      const fail = (err: AppError) => {
        if (settled) return;
        settled = true;
        try {
          zipfile.close();
        } catch {
          // ignore close errors
        }
        reject(err);
      };

      zipfile.on('error', (err) => {
        fail(new AppError(`Corrupted ZIP archive: ${err.message}`, 400, 'INVALID_ZIP_ARCHIVE'));
      });

      zipfile.on('end', () => {
        if (settled) return;
        settled = true;
        resolve(entries);
      });

      zipfile.on('entry', (entry) => {
        if (settled) return;
        entryCount += 1;
        if (entryCount > MAX_ZIP_ENTRIES) {
          fail(new AppError(`ZIP archive exceeds maximum entry count (${MAX_ZIP_ENTRIES}).`, 400, 'ZIP_LIMIT_EXCEEDED'));
          return;
        }

        if (/\/$/.test(entry.fileName)) {
          zipfile.readEntry();
          return;
        }

        if (entry.fileName.includes('..') || path.isAbsolute(entry.fileName)) {
          fail(new AppError('ZIP archive contains unsafe file path.', 400, 'INVALID_ZIP_ARCHIVE'));
          return;
        }

        totalUncompressedBytes += entry.uncompressedSize;
        if (totalUncompressedBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
          fail(new AppError('ZIP archive uncompressed size exceeds safety limit.', 400, 'ZIP_LIMIT_EXCEEDED'));
          return;
        }

        zipfile.openReadStream(entry, (streamErr, readStream) => {
          if (streamErr || !readStream) {
            fail(new AppError(`Failed to extract ZIP entry '${entry.fileName}'.`, 400, 'INVALID_ZIP_ARCHIVE'));
            return;
          }

          const chunks: Buffer[] = [];
          let entryBytes = 0;

          readStream.on('data', (chunk: Buffer) => {
            entryBytes += chunk.length;
            if (entryBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
              readStream.destroy();
              fail(new AppError('ZIP entry uncompressed stream exceeds safety limit.', 400, 'ZIP_LIMIT_EXCEEDED'));
              return;
            }
            chunks.push(chunk);
          });

          readStream.on('error', (err) => {
            fail(new AppError(`Error reading ZIP entry '${entry.fileName}': ${err.message}`, 400, 'INVALID_ZIP_ARCHIVE'));
          });

          readStream.on('end', () => {
            if (settled) return;
            const baseName = path.posix.basename(entry.fileName);
            entries.set(baseName, Buffer.concat(chunks));
            zipfile.readEntry();
          });
        });
      });

      zipfile.readEntry();
    });
  });
}

export class SocialCsvParserService {
  public static parseInstagramCsv(
    buffer: Buffer,
    fileName: string,
    requestedSnapshotDate?: string
  ): ParsedInstagramExport {
    if (buffer.length === 0) {
      throw new AppError('Uploaded CSV file is empty.', 400, 'EMPTY_CSV_FILE');
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      throw new AppError(`Uploaded file exceeds ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB limit.`, 413, 'PAYLOAD_TOO_LARGE');
    }
    if (!fileName.toLowerCase().endsWith('.csv')) {
      throw new AppError('Instagram import requires a .csv file.', 400, 'INVALID_FILE_TYPE');
    }

    const today = getTodayIsoDate();
    const snapshotDate = requestedSnapshotDate
      ? assertValidIsoDate(requestedSnapshotDate, 'snapshotDate', 'request')
      : today;

    if (snapshotDate > today) {
      throw new AppError('Snapshot date cannot be in the future.', 400, 'INVALID_DATE_RANGE');
    }

    const rows = parseCsvRows(buffer, INSTAGRAM_EXPECTED_HEADERS, fileName);
    const filenameRange = extractInstagramFilenameRange(fileName);
    const warnings: string[] = [];

    const posts: ParsedInstagramPost[] = [];
    const ignoredIds = new Set<string>();
    let rowsIgnored = 0;

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      const rowLabel = `row ${idx + 2}`;
      const accountId = (row['Account ID'] || '').trim();
      const accountUsername = (row['Account username'] || '').trim();

      if (accountId !== INSTAGRAM_TARGET_ACCOUNT_ID) {
        rowsIgnored += 1;
        if (accountId) ignoredIds.add(accountId);
        continue;
      }

      if (accountUsername && accountUsername !== INSTAGRAM_TARGET_USERNAME) {
        throw new AppError(
          `Unexpected Instagram username '${accountUsername}' for Account ID ${INSTAGRAM_TARGET_ACCOUNT_ID} at ${rowLabel}.`,
          400,
          'INVALID_ACCOUNT_METADATA'
        );
      }

      const postId = (row['Post ID'] || '').trim();
      if (!postId) {
        throw new AppError(`Missing Post ID at ${rowLabel}.`, 400, 'INVALID_CSV_ROW');
      }

      const dateCell = (row['Date'] || '').trim();
      if (dateCell.toLowerCase() !== 'lifetime') {
        throw new AppError(
          `Unsupported Instagram Date value '${dateCell}' at ${rowLabel}. Expected 'Lifetime'.`,
          400,
          'UNSUPPORTED_REPORTING_GRAIN'
        );
      }

      posts.push({
        postId,
        accountId,
        accountUsername: accountUsername || INSTAGRAM_TARGET_USERNAME,
        accountName: (row['Account name'] || '').trim(),
        description: row['Description'] ?? '',
        durationSec: parseNonNegativeInt(row['Duration (sec)'], 'Duration (sec)', rowLabel),
        publishTime: normalizePublishTime(row['Publish time'], rowLabel),
        permalink: (row['Permalink'] || '').trim(),
        postType: (row['Post type'] || '').trim(),
        views: parseNonNegativeInt(row['Views'], 'Views', rowLabel),
        reach: parseNonNegativeInt(row['Reach'], 'Reach', rowLabel),
        likes: parseNonNegativeInt(row['Likes'], 'Likes', rowLabel),
        shares: parseNonNegativeInt(row['Shares'], 'Shares', rowLabel),
        follows: parseNonNegativeInt(row['Follows'], 'Follows', rowLabel),
        comments: parseNonNegativeInt(row['Comments'], 'Comments', rowLabel),
        saves: parseNonNegativeInt(row['Saves'], 'Saves', rowLabel)
      });
    }

    if (posts.length === 0) {
      throw new AppError(
        `No rows matched authorized Instagram account '${INSTAGRAM_TARGET_USERNAME}' (${INSTAGRAM_TARGET_ACCOUNT_ID}).`,
        400,
        'NO_TARGET_ACCOUNT_ROWS'
      );
    }

    if (rowsIgnored > 0) {
      warnings.push(
        `Ignored ${rowsIgnored} row(s) belonging to non-target Instagram account(s): ${[...ignoredIds].join(', ')}.`
      );
    }

    return {
      snapshotDate,
      reportingPeriodStart: filenameRange.start,
      reportingPeriodEnd: filenameRange.end,
      rowsTotal: rows.length,
      rowsImported: posts.length,
      rowsIgnored,
      ignoredAccountIds: [...ignoredIds],
      posts,
      warnings
    };
  }

  public static async parseYouTubeUpload(buffer: Buffer, fileName: string): Promise<ParsedYouTubeExport> {
    if (buffer.length === 0) {
      throw new AppError('Uploaded file is empty.', 400, 'EMPTY_CSV_FILE');
    }
    if (buffer.length > MAX_UPLOAD_BYTES) {
      throw new AppError(`Uploaded file exceeds ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB limit.`, 413, 'PAYLOAD_TOO_LARGE');
    }

    const lowerName = fileName.toLowerCase();
    const warnings: string[] = [];
    const filenameRange = extractYouTubeFilenameRange(fileName);

    let totalsBuffer: Buffer | undefined;
    let tableBuffer: Buffer | undefined;
    let chartBuffer: Buffer | undefined;
    const processedEntries: string[] = [];

    if (lowerName.endsWith('.zip')) {
      const entries = await extractZipEntries(buffer);
      totalsBuffer = entries.get('Totals.csv');
      tableBuffer = entries.get('Table data.csv');
      chartBuffer = entries.get('Chart data.csv');

      if (!totalsBuffer && !tableBuffer && !chartBuffer) {
        throw new AppError(
          'YouTube ZIP must contain Totals.csv (and optionally Table data.csv / Chart data.csv).',
          400,
          'MISSING_YOUTUBE_CSV_ENTRIES'
        );
      }
      if (!totalsBuffer) {
        throw new AppError('YouTube ZIP export is missing required Totals.csv.', 400, 'MISSING_YOUTUBE_TOTALS_CSV');
      }
      for (const name of ['Totals.csv', 'Table data.csv', 'Chart data.csv']) {
        if (entries.has(name)) processedEntries.push(name);
      }
    } else if (lowerName.endsWith('.csv')) {
      totalsBuffer = buffer;
      processedEntries.push(fileName);
    } else {
      throw new AppError('YouTube import requires a .zip export archive or Totals.csv.', 400, 'INVALID_FILE_TYPE');
    }

    // 1. Parse Totals.csv (daily channel Views)
    const totalsRows = parseCsvRows(totalsBuffer, YOUTUBE_TOTALS_HEADERS, 'Totals.csv');
    const dailyViews: ParsedYouTubeDailyView[] = [];
    for (let i = 0; i < totalsRows.length; i++) {
      const row = totalsRows[i];
      const rowLabel = `Totals.csv row ${i + 2}`;
      const date = assertValidIsoDate(row['Date'], 'Date', rowLabel);
      const views = parseNonNegativeInt(row['Views'], 'Views', rowLabel);
      dailyViews.push({ date, views });
    }

    const sortedDailyDates = dailyViews.map((r) => r.date).sort();
    const dailyDataStart = sortedDailyDates[0] ?? null;
    const dailyDataEnd = sortedDailyDates[sortedDailyDates.length - 1] ?? null;

    // Preserve ZIP export period separately from Totals.csv date range
    const reportingPeriodStart = filenameRange.start ?? dailyDataStart;
    const reportingPeriodEnd = filenameRange.end ?? dailyDataEnd;

    if (filenameRange.end && dailyDataEnd && filenameRange.end !== dailyDataEnd) {
      warnings.push(
        `Export window ends on ${filenameRange.end}, while daily Totals.csv data ends on ${dailyDataEnd}. Missing dates were not generated.`
      );
    }

    // 2. Parse Table data.csv (aggregate Total row + future video rows)
    let periodTotal: ParsedYouTubePeriodTotal | null = null;
    const videos: ParsedYouTubeVideoSummary[] = [];

    if (tableBuffer) {
      const tableRows = parseCsvRows(tableBuffer, YOUTUBE_TABLE_HEADERS, 'Table data.csv');
      for (let i = 0; i < tableRows.length; i++) {
        const row = tableRows[i];
        const rowLabel = `Table data.csv row ${i + 2}`;
        const content = (row['Content'] || '').trim();
        const metrics: ParsedYouTubePeriodTotal = {
          views: parseNonNegativeInt(row['Views'], 'Views', rowLabel),
          watchTimeHours: parseNonNegativeNumber(row['Watch time (hours)'], 'Watch time (hours)', rowLabel),
          subscribers: parseNonNegativeInt(row['Subscribers'], 'Subscribers', rowLabel),
          thumbnailImpressions: parseNonNegativeInt(row['Thumbnail impressions'], 'Thumbnail impressions', rowLabel),
          thumbnailCtrPct: parseNonNegativeNumber(
            row['Thumbnail click-through rate (%)'],
            'Thumbnail click-through rate (%)',
            rowLabel
          )
        };

        if (content === 'Total') {
          periodTotal = metrics;
        } else if (content !== '') {
          videos.push({
            videoId: content,
            videoTitle: (row['Video title'] || '').trim(),
            videoPublishTime: (row['Video publish time'] || '').trim(),
            duration: (row['Duration'] || '').trim(),
            ...metrics
          });
        }
      }
    }

    // 3. Parse Chart data.csv (future daily video views; 0 data rows is valid)
    const videoDailyViews: ParsedYouTubeVideoDailyView[] = [];
    if (chartBuffer) {
      const chartRows = parseCsvRows(chartBuffer, YOUTUBE_CHART_HEADERS, 'Chart data.csv');
      for (let i = 0; i < chartRows.length; i++) {
        const row = chartRows[i];
        const rowLabel = `Chart data.csv row ${i + 2}`;
        const videoId = (row['Content'] || '').trim();
        if (!videoId) {
          throw new AppError(`Missing Content video ID at ${rowLabel}.`, 400, 'INVALID_CSV_ROW');
        }
        videoDailyViews.push({
          date: assertValidIsoDate(row['Date'], 'Date', rowLabel),
          videoId,
          videoTitle: (row['Video title'] || '').trim(),
          videoPublishTime: (row['Video publish time'] || '').trim(),
          duration: (row['Duration'] || '').trim(),
          views: parseNonNegativeInt(row['Views'], 'Views', rowLabel)
        });
      }
    }

    if (dailyViews.length === 0 && !periodTotal && videos.length === 0 && videoDailyViews.length === 0) {
      throw new AppError('YouTube export contained zero importable rows.', 400, 'EMPTY_CSV_FILE');
    }

    const rowsTotal = dailyViews.length + (periodTotal ? 1 : 0) + videos.length + videoDailyViews.length;

    return {
      reportingPeriodStart,
      reportingPeriodEnd,
      dailyDataStart,
      dailyDataEnd,
      rowsTotal,
      rowsImported: rowsTotal,
      dailyViews,
      periodTotal,
      videos,
      videoDailyViews,
      zipEntriesProcessed: processedEntries,
      warnings
    };
  }
}
