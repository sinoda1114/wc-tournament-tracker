import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';

import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, LOCALE_HEADER } from '@/lib/i18n/config';
import { isProtectedRoute } from '@/lib/protected-routes';

/**
 * 全リクエストの入口。役割は3つ。
 *   1) 下流の auth() / currentUser() へ Clerk の認証情報を渡す。
 *   2) ログイン必須のページ（src/lib/protected-routes.ts）だけ auth.protect() でログインを求める。
 *   3) ロケール別URL（/en 等）で言語のヘッダと cookie を付ける。
 *
 * お気に入り・投票・管理画面の権限は、それぞれのサーバーアクションとページで判定する。
 * 課金の判定もここには入れない（src/lib/billing/access.ts）。
 */

/** Stripe の署名だけで認証する経路。Clerk の設定不足や障害で決済の通知を落とさないよう Clerk を通さない。 */
const STRIPE_WEBHOOK_PATH = '/api/stripe/webhook';

const ONE_YEAR = 60 * 60 * 24 * 365;

/**
 * パスの先頭セグメントが「ロケール別URLのロケール」なら返す（en/es/pt/zh）。
 * 既定の ja はプレフィックス無し（`/`）なので対象外＝`/ja` はロケール扱いしない。
 */
function localeFromPath(pathname: string): string | null {
  const seg = pathname.split('/')[1] ?? '';
  return isLocale(seg) && seg !== DEFAULT_LOCALE ? seg : null;
}

const withClerk = clerkMiddleware(async (auth, req) => {
  if (isProtectedRoute(req.nextUrl.pathname)) {
    await auth.protect();
  }

  // ロケール別URL（/en 等）は公開ブラウズだが、保護対象詳細（/en/matches/[id] 等）でも
  // 上の protect 通過後にここで言語ヘッダ/cookie を注入したい。よって locale 判定は protect の後。
  const locale = localeFromPath(req.nextUrl.pathname);
  if (!locale) {
    return NextResponse.next();
  }

  // ロケール別URL（/en 等）。x-wc-locale を下流(RSC)へ渡し、cookie に焼いて言語継続。
  const headers = new Headers(req.headers);
  headers.set(LOCALE_HEADER, locale);
  const res = NextResponse.next({ request: { headers } });
  res.cookies.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: ONE_YEAR,
    sameSite: 'lax',
  });
  return res;
});

export default function proxy(req: NextRequest, event: NextFetchEvent) {
  if (req.nextUrl.pathname === STRIPE_WEBHOOK_PATH) return NextResponse.next();
  return withClerk(req, event);
}

export const config = {
  matcher: [
    // Next.js の内部ファイルと、実在する静的ファイルだけを除く。拡張子の有無では判定しない。
    // ヘッダーが auth() を呼ぶため、ここを通らないパスは 404 にならず 500 になる（/wp-login.php など）。
    '/((?!_next/(?:static|image)|(?:favicon\\.ico|icon\\.png|apple-icon\\.png|opengraph-image\\.png|robots\\.txt|sitemap\\.xml|llms\\.txt|manifest\\.webmanifest)$).*)',
    // API ルートは常に通す（Clerk auth コンテキスト供給のため）。
    '/(api|trpc)(.*)',
  ],
};
