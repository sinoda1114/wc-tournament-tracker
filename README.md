# MatchFav（WC2026 トーナメントトラッカー）

FIFA ワールドカップ 2026 の日程・結果・出場国・優勝予想を見られる非公式の Web アプリです。公開サイトは https://matchfav.com です。

## 技術スタック

- Next.js（App Router）/ React / Mantine
- Turso（`@libsql/client`、SQL を直接書く。スキーマの正本は `src/db/migrations/`）
- Clerk（ログイン）
- Stripe（買い切りの決済。販売は 2026-09-30 で終了）
- Vitest

## セットアップ

```bash
npm ci
cp .env.example .env.local   # 各変数の説明は .env.example にある
npm run db:migrate
npm run db:seed
npm run dev
```

手元だけで試すときは、`.env.local` の `TURSO_DATABASE_URL` を `file:local.db` にします。

## 主な画面

| パス | 内容 | 見られる人 |
|---|---|---|
| `/` | 決勝トーナメント表 | 全員 |
| `/groups`、`/teams`、`/rankings` | 順位表、出場国、得点と警告 | 全員 |
| `/matches/[id]`、`/teams/[code]` | 試合とチームの詳細 | ログインした人 |
| `/prediction`、`/favorites` | 優勝予想と投票、お気に入り | 決勝トーナメント期間は購入した人 |
| `/admin` | 試合結果の編集 | `ADMIN_EMAILS` に載せたメールアドレスの人 |

`/en`、`/es`、`/pt`、`/zh` はトップページの各言語版です。

## 検証

```bash
npx tsc --noEmit
npm run lint
npm test
npm run build
```

開発の進め方は [AGENTS.md](./AGENTS.md) にあります。
