"use client";

import { useFormStatus } from "react-dom";
import { vi } from "../_content/vi";
import s from "../public.module.css";

// Nút đăng xuất dùng chung trong khu vực công khai, tự khóa trong khi Server Action đang xử lý.
export default function SignOutButton({
  variant = "secondary",
  disabled = false,
}: {
  variant?: "primary" | "secondary";
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={variant === "primary" ? s.primary : s.secondary}
      disabled={disabled || pending}
      aria-busy={pending}
    >
      {pending ? vi.pending : vi.logout}
    </button>
  );
}
