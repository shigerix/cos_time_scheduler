import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCsv } from '../src/sheet/csv.ts';
import type { SheetTables } from '../src/sheet/parseSheet.ts';

export const SHEET_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-ab';

export function fixtureCsv(tab: string): string {
  return readFileSync(join(process.cwd(), 'fixtures/sheet', `${tab}.csv`), 'utf8');
}
export function fixtureTables(): SheetTables {
  return { basic: parseCsv(fixtureCsv('基本')), venue: parseCsv(fixtureCsv('会場')), people: parseCsv(fixtureCsv('参加者')), slots: parseCsv(fixtureCsv('予定')) };
}
