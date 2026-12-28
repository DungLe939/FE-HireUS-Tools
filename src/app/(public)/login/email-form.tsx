"use client";

import type { ReactNode } from "react";
import { useActionState, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff, MailCheck } from "lucide-react";
import { sanitizePostLoginPath } from "@/lib/auth/auth-session";
import { vi } from "../_content/vi";
import s from "../public.module.css";
import { signInWithEmail, signUpWithEmail } from "./actions";

interface EmailFormProps {
  signup: boolean;
  disabled: boolean;
  nextPath: string;
  alternativeAuth?: ReactNode;
}

// Biểu mẫu email chuyển tiếp đích an toàn tới Server Action và bước xác nhận thư.
function EmailFormFields({ signup, disabled, nextPath, alternativeAuth, onReset }: EmailFormProps & { onReset: () => void }) {
  const safeNext = sanitizePostLoginPath(nextPath);
  const [state, action, pending] = useActionState(signup ? signUpWithEmail : signInWithEmail, null);
  const [visible, setVisible] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  // Khi cần xác nhận email, giữ đích điều hướng trong link quay lại đăng nhập.
  if (state && !state.error) {
    const loginHref = state.nextPath === "/dashboard" ? "/login" : "/login?next=" + encodeURIComponent(state.nextPath);
    return (
      <div className={s.inbox} role="status">
        <div className={s.inboxNotice}>
          <p className={s.inboxHeader}><MailCheck size={18} aria-hidden="true" /><span>{vi.checkInboxTitle}</span></p>
          {state.email && <p className={s.inboxEmail}>{state.email}</p>}
          <p>{vi.checkInbox}</p>
        </div>
        <div className={s.inboxActions}>
          <Link href={loginHref} className={s.primary}>{vi.backToLogin}</Link>
          <button type="button" className={s.secondary} onClick={onReset} disabled={disabled}>{vi.useOtherEmail}</button>
        </div>
      </div>
    );
  }

  return (
    <>
      <form className={s.emailForm} action={action}>
        <input type="hidden" name="next" value={safeNext} />
        <label htmlFor="email">{vi.email}</label>
        <input id="email" type="email" name="email" autoComplete="username" value={email}
          onChange={(event) => setEmail(event.target.value)} required disabled={disabled} readOnly={pending} />
        <label htmlFor="password">{vi.password}</label>
        <div className={s.password}>
          <input id="password" name="password" required disabled={disabled} readOnly={pending}
            type={visible ? "text" : "password"} autoComplete={signup ? "new-password" : "current-password"}
            value={password} onChange={(event) => setPassword(event.target.value)} />
          <button type="button" aria-label={visible ? vi.hide : vi.show} disabled={disabled || pending}
            onClick={() => setVisible((prev) => !prev)}>
            {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
          </button>
        </div>
        {signup && (
          <>
            <label htmlFor="confirm">{vi.confirm}</label>
            <input id="confirm" name="confirm" type={visible ? "text" : "password"} autoComplete="new-password"
              value={confirm} onChange={(event) => setConfirm(event.target.value)} disabled={disabled} readOnly={pending} required />
          </>
        )}
        {state?.error && <p className={s.formError} role="alert">{state.error}</p>}
        <button type="submit" className={s.primary} disabled={disabled || pending} aria-busy={pending}>
          {pending ? vi.pending : signup ? vi.signup : vi.login}
        </button>
      </form>
      {alternativeAuth}
    </>
  );
}

// Bọc bộ đếm lượt thử để người dùng có thể nhập email khác mà không cần tải lại trang.
export default function EmailForm(props: EmailFormProps) {
  const [attempt, setAttempt] = useState(0);
  return <EmailFormFields key={attempt} {...props} onReset={() => setAttempt((count) => count + 1)} />;
}
