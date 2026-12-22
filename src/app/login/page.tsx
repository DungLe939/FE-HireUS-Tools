import type { Metadata } from "next";
import { LoginCard } from "@/components/auth/login-card";

export const metadata: Metadata = {
  title: "Đăng nhập | HireUS Tools",
  description: "Đăng nhập tài khoản HireUS Tools bằng Supabase Auth.",
};

// Trang đăng nhập dùng chung tiếp nhận ?next= và ?reason=expired cho mọi phân hệ.
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reason?: string; error?: string }>;
}) {
  const params = await searchParams;
  return (
    <LoginCard
      nextPath={params.next}
      reason={params.reason}
      oauthError={params.error}
    />
  );
}
