"use client";

import { useActionState, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { vi } from "../vi";
import s from "../page.module.css";
import { authenticate } from "./actions";

// Dùng chung biểu mẫu, tách trạng thái khi chuyển giữa đăng nhập và đăng ký.
export default function EmailForm({
  signup,
  disabled,
}: {
  signup: boolean;
  disabled: boolean;
}) {
  const [state, action, pending] = useActionState(
    authenticate.bind(null, signup),
    null,
  );
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState("");

  // Dừng gửi lại khi Supabase đang chờ người dùng mở thư xác nhận.
  if (state && !state.error) {
    return (
      <p className={s.inbox} role="status">
        {vi.checkInbox}
      </p>
    );
  }

  return (
    <form className={s.emailForm} action={action}>
      <label htmlFor="email">{vi.email}</label>
      <input
        id="email"
        type="email"
        name="email"
        autoComplete="username"
        defaultValue={state?.email}
        required
        readOnly={pending}
      />
      <label htmlFor="password">{vi.password}</label>
      <div className={s.password}>
        <input
          id="password"
          name="password"
          required
          readOnly={pending}
          type={visible ? "text" : "password"}
          autoComplete={signup ? "new-password" : "current-password"}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <button
          type="button"
          aria-label={visible ? vi.hide : vi.show}
          onClick={() => setVisible(!visible)}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {signup && (
        <>
          <label htmlFor="confirm">{vi.confirm}</label>
          <input
            id="confirm"
            name="confirm"
            type={visible ? "text" : "password"}
            autoComplete="new-password"
            readOnly={pending}
            required
          />
        </>
      )}
      {state?.error && (
        <p className={s.formError} role="alert">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        className={s.primary}
        disabled={disabled || pending}
        aria-busy={pending}
      >
        {pending ? vi.pending : signup ? vi.signup : vi.login}
      </button>
    </form>
  );
}
