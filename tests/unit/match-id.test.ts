import { describe, expect, it } from 'vitest';

import { parseMatchId } from '@/lib/match-id';

describe('parseMatchId', () => {
  it('数字だけの試合番号を読む', () => {
    expect(parseMatchId('51')).toBe(51);
    expect(parseMatchId('104')).toBe(104);
  });

  it.each(['51.0', '0x33', '1e2', ' 51', '-1', '0', '', 'abc', '99999999999'])(
    '%j は受け付けない',
    (raw) => {
      expect(parseMatchId(raw)).toBeNull();
    },
  );
});
