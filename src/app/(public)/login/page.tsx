import Link from "next/link";
import { signOut } from "@/lib/supabase/actions";
import { serverClient } from "@/lib/supabase/server";
import { Footer, Header, Illustration } from "../_components/public-ui";
import SignOutButton from "../_components/sign-out-button";
import { vi } from "../_content/vi";
import s from "../public.module.css";
import { signIn } from "./actions";
import EmailForm from "./email-form";
import GoogleButton from "./google-button";

// Tiêu đề riêng cho trang đăng nhập.
export const metadata = { title: vi.login };

// Chỉ hiển thị trạng thái tài khoản sau khi Supabase xác minh phiên hiện tại.
export default async function Login({ searchParams }: PageProps<"/login">) {
  const client = await serverClient(true);
  const [result, params] = await Promise.all([
    client?.auth.getUser(),
    searchParams,
  ]);
  const user = result?.data.user;
  const signup = !user && params.mode === "signup";
  const sessionError =
    result?.error && result.error.name !== "AuthSessionMissingError";

  // Không hiển thị trực tiếp thông báo nhận từ nhà cung cấp hoặc URL.
  const notice = !client
    ? vi.unavailable
    : params.error === "logout"
      ? vi.logoutError
      : params.error === "oauth"
        ? vi.oauthError
        : sessionError
          ? vi.sessionError
          : null;

  // Khối phương thức phụ (Google + chuyển chế độ) được truyền vào EmailForm để tự ẩn khi hiện checkInbox.
  const alternativeAuth = (
    <>
      <p className={s.divider}>{vi.or}</p>
      <form action={signIn}>
        <GoogleButton disabled={!client} />
      </form>
      <p className={s.switchMode}>
        {signup ? vi.returning : vi.newUser}{" "}
        <Link href={signup ? "/login" : "/login?mode=signup"}>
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
          <h1>{user ? vi.connected : signup ? vi.signupTitle : vi.welcome}</h1>
          {user ? (
            <>
              <p className={s.intro}>{user.email ?? vi.account}</p>
              <div className={s.signedInActions}>
                <Link href="/dashboard" className={s.primary}>
                  {vi.openDashboard}
                </Link>
                <Link href="/" className={s.secondary}>
                  {vi.home}
                </Link>
                <form action={signOut}>
                  <SignOutButton variant="secondary" disabled={!client} />
                </form>
              </div>
            </>
          ) : (
            <EmailForm
              key={String(signup)}
              signup={signup}
              disabled={!client}
              alternativeAuth={alternativeAuth}
            />
          )}
          {notice && (
            <p role="alert" className={s.notice}>
              {notice}
            </p>
          )}
        </section>
      </main>
      <Footer />
    </div>
  );
}
