import 'server-only';

import type { VenueCoordinate } from './coordinates';

/**
 * WeatherAPI レスポンスのキャッシュ保持時間（秒）。
 * 「会場×座標」でキャッシュキーが決まるため、ユーザー数に関係なく外部コールは
 * 会場数×(24h/この秒数) に固定される。3時間ごと更新で十分。
 */
const REVALIDATE_SECONDS = 3 * 60 * 60;

/** 応答が遅いときに試合詳細の表示を待たせないための上限。 */
const FETCH_TIMEOUT_MS = 5_000;

/**
 * 指定座標の3日予報を WeatherAPI から取得する（サーバー専用）。
 * lang は付けない（表示言語に依らず全言語で同一スナップショットを共有＝データ一致のため）。
 * API キー未設定・通信失敗・非 200 は null を返し、天気機能だけ無効化してサイトは落とさない。
 * key はクライアントへ出さず、レスポンス JSON にも含まれない。
 */
export async function fetchForecast(coord: VenueCoordinate): Promise<unknown | null> {
  const apiKey = process.env.WEATHER_API_KEY;
  if (!apiKey) {
    return null;
  }

  const params = new URLSearchParams({
    key: apiKey,
    q: `${coord.lat},${coord.lon}`,
    days: '3',
    aqi: 'no',
    alerts: 'no',
  });

  try {
    const res = await fetch(
      `https://api.weatherapi.com/v1/forecast.json?${params.toString()}`,
      {
        next: { revalidate: REVALIDATE_SECONDS },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
    );
    if (!res.ok) {
      return null;
    }
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

/**
 * 指定座標・指定日の過去天気を WeatherAPI から取得する（サーバー専用）。
 * Free プランでは過去1日までのため、呼び出し側で対象日を絞ってから使う。
 */
export async function fetchHistory(
  coord: VenueCoordinate,
  date: string,
): Promise<unknown | null> {
  const apiKey = process.env.WEATHER_API_KEY;
  if (!apiKey) {
    return null;
  }

  const params = new URLSearchParams({
    key: apiKey,
    q: `${coord.lat},${coord.lon}`,
    dt: date,
  });

  try {
    const res = await fetch(
      `https://api.weatherapi.com/v1/history.json?${params.toString()}`,
      {
        next: { revalidate: REVALIDATE_SECONDS },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
    );
    if (!res.ok) {
      return null;
    }
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}
