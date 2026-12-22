// Nhóm import Next.js, provider tab, Supabase server client và component chính của phân hệ.
import type { Metadata } from "next"; // Kiểu metadata SEO/tiêu đề tab trình duyệt của Next.js.
import type { DetailTabKey } from "@/components/job-matching/background-tasks-provider"; // Kiểu tên tab hợp lệ trên URL.
import { serverClient } from "@/lib/supabase/server"; // Khởi tạo Supabase client phía server để đọc phiên đăng nhập.
import { jobMatchingContent } from "./_content/vi"; // Nguồn chuỗi tiếng Việt cho tiêu đề trang.
import { JobMatchingWorkspace } from "./_components/job-matching-workspace"; // Client Component chính của không gian làm việc.

// Khai báo tiêu đề trang cho route được bảo vệ /job-matching.
export const metadata: Metadata = {
  title: jobMatchingContent.pageTitle,
};

interface JobMatchingPageProps {
  searchParams: Promise<{
    id?: string | string[];
    tab?: string | string[];
  }>;
}

// Chấp nhận đúng 2 tab hợp lệ từ URL ?tab= để mở thẳng từ thông báo Toast.
function parseTabParam(raw: string | string[] | undefined): DetailTabKey | null {
  if (raw === "result" || raw === "skillGap") {
    return raw;
  }
  return null;
}

// Trang chính của phân hệ Đối chiếu kỹ năng & Skill Gap (hỗ trợ mở trực tiếp phiên qua ?id= và ?tab=).
export default async function JobMatchingPage({
  searchParams,
}: JobMatchingPageProps) {
  // Đọc song song query params (`?id=...&tab=...`) và phiên Supabase server để giảm độ trễ TTFB.
  const [resolvedParams, client] = await Promise.all([
    searchParams,
    serverClient(true),
  ]);

  // Lấy email người dùng để khóa bộ nhớ đệm SWR theo đúng tài khoản (tránh lộ cache khi đổi tài khoản).
  let userEmail: string | null = null;
  if (client) {
    try {
      const { data } = await client.auth.getUser();
      userEmail = data.user?.email ?? null;
    } catch {
      // Nếu đọc phiên tạm lỗi, bỏ khóa cache (`null`) thay vì làm sập toàn trang.
      userEmail = null;
    }
  }

  const initialAnalysisId =
    typeof resolvedParams.id === "string" && resolvedParams.id.trim()
      ? resolvedParams.id.trim()
      : null;
  const initialTab = parseTabParam(resolvedParams.tab);

  return (
    <JobMatchingWorkspace
      initialAnalysisId={initialAnalysisId}
      initialTab={initialTab}
      cacheUserKey={userEmail}
    />
  );
}
