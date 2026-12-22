"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { useAuth } from "@/lib/auth/auth-provider";
import { sanitizePostLoginPath } from "@/lib/auth/auth-session";
import styles from "@/components/auth/login-card.module.css";

interface LoginCardProps {
  nextPath?: string;
  reason?: string;
  oauthError?: string;
}

// Điều hướng toàn trang sau khi đăng nhập thành công để gửi cookie phiên mới qua Proxy
// và tránh dùng lại Client Router Cache bị dính HTTP 307 redirect trước lúc đăng nhập.
export function navigateAfterLogin(
  nextPath?: string,
  assignNavigation?: (url: string) => void,
): string {
  const safePath = sanitizePostLoginPath(nextPath, "/cv-builder");
  if (assignNavigation) {
    assignNavigation(safePath);
  } else if (typeof window !== "undefined") {
    window.location.assign(safePath);
  }
  return safePath;
}

// Giao diện đăng nhập dùng chung qua Supabase Auth (Email/Password và Google OAuth),
// không tự lưu password hoặc phát hành token riêng.
export function LoginCard({ nextPath, reason, oauthError }: LoginCardProps) {
  const { status, user, authConfigured, signInWithPassword, signInWithGoogle, signOut } =
    useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    oauthError ? "Đăng nhập OAuth chưa hoàn tất. Vui lòng thử lại." : null,
  );
  const safeNext = sanitizePostLoginPath(nextPath, "/cv-builder");

  // Gửi thông tin đăng nhập tới Supabase Auth; thành công thì chuyển về route đích.
  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) {
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const result = await signInWithPassword({ email, password });
      if (!result.ok) {
        setErrorMessage(result.message ?? "Đăng nhập không thành công.");
        return;
      }
      setPassword("");
      navigateAfterLogin(safeNext);
    } finally {
      setSubmitting(false);
    }
  }

  // Khởi tạo đăng nhập Google OAuth qua PKCE callback dùng chung.
  async function handleGoogleLogin() {
    if (submitting) {
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await signInWithGoogle(safeNext);
      if (!result.ok) {
        setErrorMessage(result.message ?? "Không thể mở đăng nhập Google.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className={styles.authShell} id="main-content">
      <section className={styles.authCard} aria-labelledby="auth-login-title">
        <header className={styles.authHeader}>
          <p className={styles.authSectionLabel}>HireUS Tools · Tài khoản</p>
          <h1 id="auth-login-title" className={styles.authTitle}>
            {status === "authenticated" && user ? "Tài khoản đang đăng nhập" : "Đăng nhập"}
          </h1>
          <p className={styles.authSubtitle}>
            Sử dụng tài khoản Supabase Auth của bạn để lưu và đồng bộ CV trên hệ thống.
          </p>
        </header>

        {reason === "expired" || status === "expired" ? (
          <p className={styles.authBannerWarning} role="status">
            Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để tiếp tục đồng bộ dữ liệu.
          </p>
        ) : null}

        {!authConfigured ? (
          <p className={styles.authBannerError} role="alert">
            Thiếu cấu hình NEXT_PUBLIC_SUPABASE_URL hoặc NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.
          </p>
        ) : null}

        {errorMessage ? (
          <p className={styles.authBannerError} role="alert">
            {errorMessage}
          </p>
        ) : null}

        {status === "authenticated" && user ? (
          <div className={styles.authActions}>
            <p className={styles.authSubtitle}>
              Đang đăng nhập với <strong>{user.email ?? user.id}</strong>.
            </p>
            <Link className={styles.authPrimaryButton} href={safeNext} prefetch={false}>
              Mở CV Builder
            </Link>
            <button
              className={styles.authSecondaryButton}
              type="button"
              onClick={() => void signOut()}
            >
              Đăng xuất
            </button>
          </div>
        ) : (
          <>
            <form className={styles.authForm} onSubmit={handlePasswordSubmit}>
              <label className={styles.authField}>
                <span>Email</span>
                <input
                  className={styles.authInput}
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.currentTarget.value)}
                  disabled={!authConfigured || submitting}
                />
              </label>

              <label className={styles.authField}>
                <span>Mật khẩu</span>
                <input
                  className={styles.authInput}
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.currentTarget.value)}
                  disabled={!authConfigured || submitting}
                />
              </label>

              <button
                className={styles.authPrimaryButton}
                type="submit"
                disabled={!authConfigured || submitting}
              >
                {submitting ? "Đang đăng nhập…" : "Đăng nhập bằng Email"}
              </button>
            </form>

            <div className={styles.authDivider}>
              <span>hoặc</span>
            </div>

            <button
              className={styles.authSecondaryButton}
              type="button"
              onClick={() => void handleGoogleLogin()}
              disabled={!authConfigured || submitting}
            >
              Tiếp tục với Google
            </button>

            {/* Tắt prefetch để không làm Next.js cache sẵn redirect 307 khi người dùng chưa đăng nhập. */}
            <Link className={styles.authFooterLink} href="/cv-builder" prefetch={false}>
              ← Quay lại CV Builder
            </Link>
          </>
        )}
      </section>
    </main>
  );
}
