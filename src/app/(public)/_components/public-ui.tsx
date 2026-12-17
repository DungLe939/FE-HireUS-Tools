import Link from "next/link";
import {
  ArrowUpRight,
  AudioLines,
  BriefcaseBusiness,
  Check,
  GitFork,
  Sparkles,
  User,
} from "lucide-react";
import { signOut } from "@/lib/supabase/actions";
import { vi } from "../_content/vi";
import s from "../public.module.css";
import SignOutButton from "./sign-out-button";

// Tên sản phẩm luôn đưa người dùng về trang giới thiệu.
export function Brand() {
  return (
    <Link href="/" className={s.brand}>
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <path
          fill="currentColor"
          d="M6 2h8l-2 11h8l2-11h8l-5 28h-8l2-11h-8L9 30H1Z"
        />
      </svg>
      {vi.brand}
    </Link>
  );
}

// Thanh đầu trang công khai: hiển thị nút vào đăng nhập, quay về trang chủ hoặc trạng thái đã đăng nhập.
export function Header({
  login = false,
  signedIn = false,
  userEmail = null,
  canSignOut = false,
}: {
  login?: boolean;
  signedIn?: boolean;
  userEmail?: string | null;
  canSignOut?: boolean;
}) {
  return (
    <header className={s.header}>
      <Brand />
      <nav aria-label={vi.nav}>
        <Link href="/#tools">{vi.tools}</Link>
        <Link href="/#faq">{vi.faq}</Link>
      </nav>
      {login ? (
        <Link className={s.secondary} href="/">
          {vi.home}
        </Link>
      ) : signedIn ? (
        <div className={s.accountActions}>
          <Link
            href="/login"
            className={s.accountBadge}
            title={userEmail ?? vi.account}
          >
            <User size={16} aria-hidden="true" />
            <span className={s.accountEmail}>{userEmail ?? vi.account}</span>
          </Link>
          <form action={signOut}>
            <SignOutButton variant="secondary" disabled={!canSignOut} />
          </form>
        </div>
      ) : (
        <Link href="/login" className={s.primary}>
          {vi.start}
          <ArrowUpRight size={18} aria-hidden="true" />
        </Link>
      )}
    </header>
  );
}

// Minh họa CV và âm thanh bằng hình khối, không dùng dữ liệu ứng viên giả.
export function Illustration() {
  return (
    <div className={s.art} aria-hidden="true">
      <div className={s.orb} />
      <div className={s.paper}>
        <svg viewBox="0 0 200 250" fill="var(--hairline)">
          <circle cx="44" cy="46" r="25" fill="var(--soft-ember)" />
          <g fill="var(--ember-core)">
            <circle cx="44" cy="40" r="9" />
            <path d="M27 62q17-26 34 0a24 24 0 0 1-34 0" />
          </g>
          <g strokeLinecap="round" strokeWidth="7">
            <path
              stroke="var(--charred-ash)"
              d="M87 39h71M24 98h55M24 170h44"
            />
            <path
              stroke="var(--hairline)"
              d="M87 55h47M24 117h150M24 132h118M24 189h150M24 204h99"
            />
          </g>
        </svg>
      </div>
      <span className={s.case}>
        <BriefcaseBusiness />
      </span>
      <span className={s.tick}>
        <Check />
      </span>
      <span className={s.sound}>
        <AudioLines />
        <svg
          viewBox="0 0 96 36"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        >
          <path d="M4 16v4m6-10v16m6-21v26m6-19v12m6-8v4m6-10v16m6-21v26m6-28v30m6-21v12m6-10v8m6-14v20m6-24v28m6-21v14m6-10v6m6-8v10m6-8v6" />
        </svg>
      </span>
      <Sparkles className={s.spark} />
    </div>
  );
}

// Tách liên kết nội bộ, các repo trong .gitmodules và hồ sơ thành viên theo PA04.
export function Footer() {
  return (
    <footer className={s.footer}>
      <div className={s.footerGrid}>
        <div className={s.identity}>
          <Brand />
          <p>{vi.tagline}</p>
          <a
            className={s.repository}
            href="https://github.com/DungLe939/HireUS-Tools"
          >
            <GitFork size={18} aria-hidden="true" />
            {vi.repository}
            <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
        <nav aria-label={vi.discover}>
          <h2>{vi.discover}</h2>
          <ul>
            <li>
              <Link href="/">{vi.home}</Link>
            </li>
            <li>
              <Link href="/#tools">{vi.tools}</Link>
            </li>
            <li>
              <Link href="/#faq">{vi.faq}</Link>
            </li>
          </ul>
        </nav>
        <div>
          <h2>{vi.project}</h2>
          <ul>
            {vi.repositories.map(({ title, repo }) => (
              <li key={repo}>
                <a href={`https://github.com/DungLe939/${repo}`}>
                  {title}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2>{vi.team}</h2>
          <ul>
            {vi.members.map(({ name, url }) => (
              <li key={url}>
                <a href={url}>
                  {name}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p className={s.credit}>
        <span>{vi.credit}</span>
        <span>{vi.group}</span>
      </p>
    </footer>
  );
}
