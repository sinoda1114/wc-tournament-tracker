import { describe, expect, it } from 'vitest';

import {
  parseDateParam,
  toJstYmd,
  todayJst,
} from '@/lib/date-filter';

describe('todayJst', () => {
  it('JST 20:00 はその日付を返す', () => {
    expect(todayJst(new Date('2026-06-11T20:00:00+09:00'))).toBe('2026-06-11');
  });

  it('UTC 00:00 はJST 09:00 で同日付を返す', () => {
    expect(todayJst(new Date('2026-06-11T00:00:00Z'))).toBe('2026-06-11');
  });

  it('UTC 14:59 (JST 23:59) は前日のまま', () => {
    expect(todayJst(new Date('2026-06-10T14:59:59Z'))).toBe('2026-06-10');
  });

  it('UTC 15:00 (JST 翌日 00:00) で日付が繰り上がる', () => {
    expect(todayJst(new Date('2026-06-10T15:00:00Z'))).toBe('2026-06-11');
  });

  it('年・月の境界でも JST 基準で繰り上がる', () => {
    expect(todayJst(new Date('2026-12-31T15:00:00Z'))).toBe('2027-01-01');
    expect(todayJst(new Date('2026-06-30T15:00:00Z'))).toBe('2026-07-01');
  });
});

describe('parseDateParam', () => {
  it('正しい YYYY-MM-DD は date kind になる', () => {
    expect(parseDateParam('2026-06-11')).toEqual({ kind: 'date', date: '2026-06-11' });
  });

  it('null は all', () => {
    expect(parseDateParam(null)).toEqual({ kind: 'all' });
  });

  it('undefined は all', () => {
    expect(parseDateParam(undefined)).toEqual({ kind: 'all' });
  });

  it('空文字は all', () => {
    expect(parseDateParam('')).toEqual({ kind: 'all' });
  });

  it('形式不正は all', () => {
    expect(parseDateParam('invalid')).toEqual({ kind: 'all' });
    expect(parseDateParam('2026/06/11')).toEqual({ kind: 'all' });
    expect(parseDateParam('06-11-2026')).toEqual({ kind: 'all' });
  });

  it('範囲外の月日は all（カレンダー実在チェック）', () => {
    expect(parseDateParam('2026-13-50')).toEqual({ kind: 'all' });
    expect(parseDateParam('2026-02-30')).toEqual({ kind: 'all' });
    expect(parseDateParam('2026-00-10')).toEqual({ kind: 'all' });
    expect(parseDateParam('2026-06-32')).toEqual({ kind: 'all' });
  });

  it('うるう年でない 2 月 29 日は all', () => {
    expect(parseDateParam('2025-02-29')).toEqual({ kind: 'all' });
  });

  it('うるう年の 2 月 29 日は date kind', () => {
    expect(parseDateParam('2024-02-29')).toEqual({ kind: 'date', date: '2024-02-29' });
  });
});

describe('toJstYmd', () => {
  it('米東部の夜キックオフ(7/19 15:00 ET)は JST で翌日(7/20)', () => {
    expect(toJstYmd('2026-07-19T15:00:00-04:00')).toBe('2026-07-20');
  });

  it('米太平洋の昼キックオフ(6/28 12:00 PDT)は JST で翌日(6/29)', () => {
    expect(toJstYmd('2026-06-28T12:00:00-07:00')).toBe('2026-06-29');
  });

  it('null/undefined/不正値は null を返す', () => {
    expect(toJstYmd(null)).toBeNull();
    expect(toJstYmd(undefined)).toBeNull();
    expect(toJstYmd('not-a-date')).toBeNull();
  });
});

describe('parseDatesParam (複数日)', () => {
  it('カンマ区切りを配列で返す（重複除去・昇順）', async () => {
    const { parseDatesParam } = await import('@/lib/date-filter');
    expect(parseDatesParam('2026-06-19,2026-06-18,2026-06-19')).toEqual([
      '2026-06-18',
      '2026-06-19',
    ]);
  });

  it('単一日も配列で返す', async () => {
    const { parseDatesParam } = await import('@/lib/date-filter');
    expect(parseDatesParam('2026-06-11')).toEqual(['2026-06-11']);
  });

  it('不正な日付は捨てて有効分のみ返す', async () => {
    const { parseDatesParam } = await import('@/lib/date-filter');
    expect(parseDatesParam('invalid,2026-06-18,2026-13-50')).toEqual(['2026-06-18']);
  });

  it('null/空文字は空配列', async () => {
    const { parseDatesParam } = await import('@/lib/date-filter');
    expect(parseDatesParam(null)).toEqual([]);
    expect(parseDatesParam('')).toEqual([]);
  });

  it('上限14日で切り詰める', async () => {
    const { parseDatesParam } = await import('@/lib/date-filter');
    const many = Array.from({ length: 20 }, (_, i) =>
      `2026-06-${String(i + 1).padStart(2, '0')}`,
    ).join(',');
    expect(parseDatesParam(many)).toHaveLength(14);
  });
});

describe('serializeDatesParam', () => {
  it('配列をカンマ区切りへ・空はnull', async () => {
    const { serializeDatesParam } = await import('@/lib/date-filter');
    expect(serializeDatesParam(['2026-06-18', '2026-06-19'])).toBe('2026-06-18,2026-06-19');
    expect(serializeDatesParam([])).toBeNull();
  });
});

describe('filterMatchesByDates', () => {
  it('複数日のいずれかに一致する試合を返す', async () => {
    const { filterMatchesByDates } = await import('@/lib/date-filter');
    const ms = [
      { matchDate: '2026-06-18', kickoffAt: null },
      { matchDate: '2026-06-19', kickoffAt: null },
      { matchDate: '2026-06-20', kickoffAt: null },
    ];
    expect(filterMatchesByDates(ms, ['2026-06-18', '2026-06-20'], 'Asia/Tokyo')).toHaveLength(2);
    expect(filterMatchesByDates(ms, [], 'Asia/Tokyo')).toHaveLength(3);
  });

  it('観戦者の表示TZの暦日で判定する', async () => {
    const { filterMatchesByDates } = await import('@/lib/date-filter');
    // 6/18 20:00（ニューヨーク）は、日本時間では 6/19 09:00。
    const ms = [{ matchDate: '2026-06-18', kickoffAt: '2026-06-18T20:00:00-04:00' }];
    expect(filterMatchesByDates(ms, ['2026-06-18'], 'America/New_York')).toHaveLength(1);
    expect(filterMatchesByDates(ms, ['2026-06-19'], 'America/New_York')).toHaveLength(0);
    expect(filterMatchesByDates(ms, ['2026-06-19'], 'Asia/Tokyo')).toHaveLength(1);
  });
});

describe('parseQuickDayParam / resolveQuickDay（バッジとカレンダーの分離）', () => {
  it('有効なキーをそのまま返す', async () => {
    const { parseQuickDayParam } = await import('@/lib/date-filter');
    expect(parseQuickDayParam('today')).toBe('today');
    expect(parseQuickDayParam('yesterday')).toBe('yesterday');
    expect(parseQuickDayParam('tomorrow')).toBe('tomorrow');
    expect(parseQuickDayParam('day-after-tomorrow')).toBe('day-after-tomorrow');
  });

  it('不正・空は null', async () => {
    const { parseQuickDayParam } = await import('@/lib/date-filter');
    expect(parseQuickDayParam('nope')).toBeNull();
    expect(parseQuickDayParam(null)).toBeNull();
    expect(parseQuickDayParam('')).toBeNull();
  });

  it('キーをTZ基準の暦日に解決する', async () => {
    const { resolveQuickDay } = await import('@/lib/date-filter');
    const now = new Date('2026-06-11T12:00:00+09:00');
    expect(resolveQuickDay('today', 'Asia/Tokyo', now)).toBe('2026-06-11');
    expect(resolveQuickDay('yesterday', 'Asia/Tokyo', now)).toBe('2026-06-10');
    expect(resolveQuickDay('tomorrow', 'Asia/Tokyo', now)).toBe('2026-06-12');
    expect(resolveQuickDay('day-after-tomorrow', 'Asia/Tokyo', now)).toBe('2026-06-13');
  });
});
