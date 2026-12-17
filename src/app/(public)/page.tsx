import Link from "next/link";
import {
  ArrowDown,
  ArrowRight,
  BriefcaseBusiness,
  FileText,
  Mic,
  Plus,
  ScanSearch,
} from "lucide-react";
import { serverClient } from "@/lib/supabase/server";
import { Footer, Header, Illustration } from "./_components/public-ui";
import { vi } from "./_content/vi";
import s from "./public.module.css";

// Thứ tự biểu tượng tương ứng với bốn phân hệ trong bản dịch.
const icons = [FileText, BriefcaseBusiness, ScanSearch, Mic];

// Trang chủ giới thiệu các phân hệ và phản ánh phiên đăng nhập hiện tại sau khi chuyển hướng từ /login.
export default async function Home() {
  const client = await serverClient(true);
  let userEmail: string | null = null;
  let signedIn = false;

  if (client) {
    try {
      const { data, error } = await client.auth.getUser();
      if (!error && data.user) {
        signedIn = true;
        userEmail = data.user.email ?? null;
      }
    } catch {
      // Giữ trang giới thiệu hiển thị bình thường nếu dịch vụ xác thực tạm gián đoạn.
    }
  }

  return (
    <div className={s.container}>
      <Header
        signedIn={signedIn}
        userEmail={userEmail}
        canSignOut={Boolean(client)}
      />
      <main>
        <section className={s.hero}>
          <div>
            <p className={s.label}>{vi.label}</p>
            <h1>
              {vi.title} <span>{vi.highlight}</span>
            </h1>
            <p className={s.intro}>{vi.intro}</p>
            <div className={s.buttons}>
              {signedIn ? (
                <>
                  <Link href="/dashboard" className={s.primary}>
                    {vi.openDashboard}
                    <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                  <a href="#tools" className={s.secondary}>
                    {vi.explore}
                    <ArrowDown size={16} aria-hidden="true" />
                  </a>
                </>
              ) : (
                <>
                  <Link href="/login" className={s.primary}>
                    {vi.start}
                    <ArrowRight size={18} aria-hidden="true" />
                  </Link>
                  <a href="#tools" className={s.secondary}>
                    {vi.explore}
                    <ArrowDown size={16} aria-hidden="true" />
                  </a>
                </>
              )}
            </div>
          </div>
          <Illustration />
        </section>
        <section id="tools" className={s.section}>
          <p className={s.label}>(01) {vi.tools}</p>
          <h2>{vi.heading}</h2>
          <div className={s.cards}>
            {vi.features.map(([title, text], index) => {
              // Mỗi thẻ chỉ giới thiệu chức năng, không dẫn sang route chưa triển khai.
              const Icon = icons[index];
              return (
                <article key={title}>
                  <span>
                    <Icon size={22} aria-hidden="true" />
                  </span>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </article>
              );
            })}
          </div>
        </section>
        <section id="faq" className={s.section}>
          <p className={s.label}>(02) {vi.faq}</p>
          {vi.questions.map(([question, answer]) => (
            <details key={question}>
              <summary>
                {question}
                <Plus size={20} aria-hidden="true" />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </section>
      </main>
      <Footer />
    </div>
  );
}
