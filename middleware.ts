import { NextResponse, type NextRequest } from "next/server";
import {
  createSessionToken,
  SESSION_COOKIE,
  sessionCookieOptions,
  verifySessionToken,
} from "@/app/lib/session";

/**
 * アクセスのたびにセッショントークンを発行し直して期限を1年先に伸ばす（ローリングセッション）。
 * 使い続けているかぎりログインし直さなくて済む。
 * トークンに exp を埋めているので、Cookieの期限だけでなくトークン自体を作り直す必要がある。
 */
export function middleware(req: NextRequest) {
  const res = NextResponse.next();
  const user = verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (user) {
    res.cookies.set(SESSION_COOKIE, createSessionToken(user), sessionCookieOptions());
  }
  return res;
}

export const config = {
  // createHmac を使うので Node ランタイムで動かす
  runtime: "nodejs",
  // 静的ファイルと、Cookieを自分で操作する認証APIは素通りさせる
  // （/api/auth/logout の削除を打ち消してしまうため）
  matcher: ["/((?!_next/static|_next/image|api/auth|.*\\.png$|.*\\.ico$|.*\\.svg$).*)"],
};
