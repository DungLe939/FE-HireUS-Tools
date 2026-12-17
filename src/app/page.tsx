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
import { Footer, Header, Illustration } from "./public-ui";
import { vi } from "./vi";
import s from "./page.module.css";

// Thứ tự biểu tượng tương ứng với bốn phân hệ trong bản dịch.
const icons = [FileText, BriefcaseBusiness, ScanSearch, Mic];

// Trang giới thiệu dùng liên kết và details gốc để hoạt động cả khi chưa tải JS.
export default function Home() {
  return (
    <div className={s.container}>
      <Header />
      <main>
        <section className={s.hero}>
          <div>
            <p className={s.label}>{vi.label}</p>
            <h1>
              {vi.title} <span>{vi.highlight}</span>
            </h1>
            <p className={s.intro}>{vi.intro}</p>
            <div className={s.buttons}>
              <Link href="/login" className={s.primary}>
                {vi.start}
                <ArrowRight size={18} />
              </Link>
              <a href="#tools" className={s.secondary}>
                {vi.explore}
                <ArrowDown size={16} />
              </a>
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
                    <Icon size={22} />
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
                <Plus size={20} />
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
