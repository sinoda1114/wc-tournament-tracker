import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * 端末間お気に入り同期の整合性（サーバ権威 + 単品デルタ）の回帰テスト。
 *
 * 守りたい契約（不具合: PCで消した★がスマホ操作で蘇る、の再発防止）:
 *  1. syncFavoritesAction は **サーバを正**として返す。anonAdds が空なら、端末ローカルの
 *     古いキャッシュと和集合せず remote をそのまま返す＝他端末の削除を蘇らせない。
 *  2. anonAdds（ログアウト中に付けた★）があるときだけ加算マージする（加算のみ）。
 *  3. add/removeFavoriteAction は単品デルタを DB へ適用し、fail-closed（未ログイン/未購入×
 *     決勝T期間）では DB に触れない。
 */

vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn() }));
vi.mock('@/db/queries', () => ({
  getUserFavorites: vi.fn(async () => []),
  setUserFavorites: vi.fn(async () => {}),
  addUserFavorite: vi.fn(async () => {}),
  removeUserFavorite: vi.fn(async () => {}),
}));
vi.mock('@/lib/billing/access', () => ({ hasKnockoutAccess: vi.fn() }));

import { auth } from '@clerk/nextjs/server';

import {
  addFavoriteAction,
  removeFavoriteAction,
  syncFavoritesAction,
} from '@/app/favorites/actions';
import {
  addUserFavorite,
  getUserFavorites,
  removeUserFavorite,
  setUserFavorites,
} from '@/db/queries';
import { hasKnockoutAccess } from '@/lib/billing/access';

const authMock = vi.mocked(auth);
const getFavoritesMock = vi.mocked(getUserFavorites);
const setFavoritesMock = vi.mocked(setUserFavorites);
const addFavoriteMock = vi.mocked(addUserFavorite);
const removeFavoriteMock = vi.mocked(removeUserFavorite);
const hasAccessMock = vi.mocked(hasKnockoutAccess);

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  vi.clearAllMocks();
});

describe('syncFavoritesAction（サーバ権威）', () => {
  it('anonAdds が空なら remote をそのまま返し、書き戻さない（古いローカルと和集合しない）', async () => {
    authMock.mockResolvedValue({ userId: 'user_1' } as never);
    hasAccessMock.mockResolvedValue(true);
    // サーバ（他端末で PRY を削除済み）= ['JPN'] のみ。
    getFavoritesMock.mockResolvedValue(['JPN']);

    const res = await syncFavoritesAction([]);

    // 端末ローカルに PRY が残っていても、anonAdds 経由で渡らない限り蘇らない。
    expect(res).toEqual({ codes: ['JPN'] });
    expect(setFavoritesMock).not.toHaveBeenCalled();
  });

  it('anonAdds（ログアウト中の★）があるときだけ加算マージして書き戻す', async () => {
    authMock.mockResolvedValue({ userId: 'user_1' } as never);
    hasAccessMock.mockResolvedValue(true);
    getFavoritesMock.mockResolvedValue(['JPN']);

    const res = await syncFavoritesAction(['BRA']);

    expect(res).toEqual({ codes: ['JPN', 'BRA'] });
    expect(setFavoritesMock).toHaveBeenCalledExactlyOnceWith('user_1', ['JPN', 'BRA']);
  });

  it('加算しても増えない（既にサーバにある）なら書き込まない', async () => {
    authMock.mockResolvedValue({ userId: 'user_1' } as never);
    hasAccessMock.mockResolvedValue(true);
    getFavoritesMock.mockResolvedValue(['JPN', 'BRA']);

    const res = await syncFavoritesAction(['BRA']);

    expect(res).toEqual({ codes: ['JPN', 'BRA'] });
    expect(setFavoritesMock).not.toHaveBeenCalled();
  });

  it('未購入×決勝T期間（fail-closed）は DB に触れず、同期できなかったことを返す', async () => {
    authMock.mockResolvedValue({ userId: 'user_1' } as never);
    hasAccessMock.mockResolvedValue(false);

    const res = await syncFavoritesAction(['BRA']);

    // null を受けた端末は★を変えない。空配列を返すと端末の★がすべて消える。
    expect(res).toEqual({ codes: null });
    expect(getFavoritesMock).not.toHaveBeenCalled();
    expect(setFavoritesMock).not.toHaveBeenCalled();
  });

  it('未ログインは同期できなかったことを返し、アクセス判定にも到達しない', async () => {
    authMock.mockResolvedValue({ userId: null } as never);

    const res = await syncFavoritesAction(['BRA']);

    expect(res).toEqual({ codes: null });
    expect(hasAccessMock).not.toHaveBeenCalled();
  });

  it('DB の障害は「お気に入り0件」と区別できる値で返す', async () => {
    authMock.mockResolvedValue({ userId: 'user_1' } as never);
    hasAccessMock.mockResolvedValue(true);
    getFavoritesMock.mockRejectedValueOnce(new Error('db down'));
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(await syncFavoritesAction([])).toEqual({ codes: null });
    errorSpy.mockRestore();
  });

  it('FIFA コードの形でない値は保存しない', async () => {
    authMock.mockResolvedValue({ userId: 'user_1' } as never);
    hasAccessMock.mockResolvedValue(true);
    getFavoritesMock.mockResolvedValue([]);

    const res = await syncFavoritesAction(['jpn', 'x'.repeat(5000), '<script>', 'BR1']);

    expect(res).toEqual({ codes: ['JPN'] });
    expect(setFavoritesMock).toHaveBeenCalledExactlyOnceWith('user_1', ['JPN']);
  });
});

describe('addFavoriteAction / removeFavoriteAction（単品デルタ）', () => {
  it('add: ログイン＋アクセス可なら1件だけ追加する', async () => {
    authMock.mockResolvedValue({ userId: 'user_1' } as never);
    hasAccessMock.mockResolvedValue(true);

    const res = await addFavoriteAction('JPN');

    expect(res).toEqual({ ok: true });
    expect(addFavoriteMock).toHaveBeenCalledExactlyOnceWith('user_1', 'JPN');
  });

  it('remove: ログイン＋アクセス可なら1件だけ削除する（他端末の追加を巻き戻さない）', async () => {
    authMock.mockResolvedValue({ userId: 'user_1' } as never);
    hasAccessMock.mockResolvedValue(true);

    const res = await removeFavoriteAction('PRY');

    expect(res).toEqual({ ok: true });
    expect(removeFavoriteMock).toHaveBeenCalledExactlyOnceWith('user_1', 'PRY');
  });

  it('FIFA コードの形でない値は {ok:false}・DB に触れない', async () => {
    authMock.mockResolvedValue({ userId: 'user_1' } as never);
    hasAccessMock.mockResolvedValue(true);

    expect(await addFavoriteAction('JAPAN')).toEqual({ ok: false });
    expect(await addFavoriteAction(123 as unknown as string)).toEqual({ ok: false });
    expect(addFavoriteMock).not.toHaveBeenCalled();
  });

  it('未ログインは {ok:false}・DB に触れない', async () => {
    authMock.mockResolvedValue({ userId: null } as never);

    expect(await addFavoriteAction('JPN')).toEqual({ ok: false });
    expect(await removeFavoriteAction('JPN')).toEqual({ ok: false });
    expect(addFavoriteMock).not.toHaveBeenCalled();
    expect(removeFavoriteMock).not.toHaveBeenCalled();
    expect(hasAccessMock).not.toHaveBeenCalled();
  });

  it('未購入×決勝T期間は {ok:false}・DB に触れない（fail-closed）', async () => {
    authMock.mockResolvedValue({ userId: 'user_1' } as never);
    hasAccessMock.mockResolvedValue(false);

    expect(await addFavoriteAction('JPN')).toEqual({ ok: false });
    expect(await removeFavoriteAction('JPN')).toEqual({ ok: false });
    expect(addFavoriteMock).not.toHaveBeenCalled();
    expect(removeFavoriteMock).not.toHaveBeenCalled();
  });
});
