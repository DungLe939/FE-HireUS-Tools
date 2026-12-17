"use client";

import { useFormStatus } from "react-dom";
import { vi } from "../vi";
import s from "../page.module.css";

// Chặn thao tác lặp khi đang chuyển hướng hoặc kết thúc phiên.
export default function GoogleButton({
  signedIn,
  disabled,
}: {
  signedIn: boolean;
  disabled: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={signedIn ? s.primary : s.secondary}
      disabled={disabled || pending}
      aria-busy={pending}
    >
      {!signedIn && (
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="currentColor"
        >
          <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.07 5.07 0 0 1-2.2 3.32c-1 .67-2.26 1.06-3.72 1.06A6.65 6.65 0 0 1 12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.53 10.53 0 0 0 12 1a11 11 0 1 0 0 22c6.36 0 10.56-4.47 10.56-10.75Z" />
        </svg>
      )}
      {pending ? vi.pending : signedIn ? vi.logout : vi.continue}
    </button>
  );
}
