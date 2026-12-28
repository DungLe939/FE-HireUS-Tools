import Link from "next/link";
import { redirect } from "next/navigation";
import { sanitizePostLoginPath } from "@/lib/auth/auth-session";
import { serverClient } from "@/lib/supabase/server";
import { Footer, Header, Illustration } from "../_components/public-ui";
import { vi } from "../_content/vi";
import s from "../public.module.css";
import { signIn } from "./actions";
import EmailForm from "./email-form";
import GoogleButton from "./google-button";

// Tiêu đề riêng cho trang xác thực thống nhất.
export const metadata = { title: vi.login };

// Cùng một trang xử lý đăng nhập/đăng ký; phiên hợp lệ được đưa tới deep link đã kiểm tra.
export default async function Login({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const nextPath = sanitizePostLoginPath(params.next);
  const client = await serverClient(true);
  const result = await client?.auth.getUser();
  if (result?.data.user) redirect(nextPath);

  const sessionError = result?.error && result.error.name !== "AuthSessionMissingError";
  const signup = params.mode === "signup";
  const notice = !client ? vi.unavailable : params.error === "logout" ? vi.logoutError :
    params.error === "oauth" ? vi.oauthError : sessionError ? vi.sessionError : null;

  // Google và chuyển chế độ giữ nguyên deep link đã chuẩn hóa.
  const alternativeAuth = (
    <>
      <p className={s.divider}>{vi.or}</p>
      <form action={signIn}>
        <input type="hidden" name="next" value={nextPath} />
        <GoogleButton disabled={!client} />
      </form>
      <p className={s.switchMode}>
        {signup ? vi.returning : vi.newUser}{" "}
        <Link href={signup
          ? (nextPath === "/dashboard" ? "/login" : "/login?next=" + encodeURIComponent(nextPath))
          : "/login?mode=signup&next=" + encodeURIComponent(nextPath)}>
          {signup ? vi.login : vi.signup}
        </Link>
      </p>
    </>
  );

  return (
    <div className={s.container}>
      <Header login />
      <main className={s.login}>
        <Illustration />
        <section>
          <p className={s.label}>{vi.account}</p>
          <h1>{signup ? vi.signupTitle : vi.welcome}</h1>
          <EmailForm key={String(signup)} signup={signup} disabled={!client} nextPath={nextPath} alternativeAuth={alternativeAuth} />
          {notice && <p role="alert" className={s.notice}>{notice}</p>}
          {params.next && <p className={s.switchMode}><Link href="/">Quay lại trang chủ</Link></p>}
        </section>
      </main>
      <Footer />
    </div>
  );
}
