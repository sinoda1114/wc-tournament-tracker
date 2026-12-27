/**
 * URL の試合番号を読む。数字だけを受け付け、それ以外は null を返す。
 * `51.0` のようなドットを含むパスは proxy の対象外で、ページの auth() が例外になるため通さない。
 */
export function parseMatchId(raw: string): number | null {
  return /^[1-9]\d{0,5}$/.test(raw) ? Number(raw) : null;
}
