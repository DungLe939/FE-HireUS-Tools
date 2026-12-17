import type { Metadata } from "next";
import type { DetailTabKey } from "@/components/job-matching/background-tasks-provider";
import { jobMatchingContent } from "./_content/vi";
import { JobMatchingWorkspace } from "./_components/job-matching-workspace";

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
  const resolvedParams = await searchParams;
  const initialAnalysisId =
    typeof resolvedParams.id === "string" && resolvedParams.id.trim()
      ? resolvedParams.id.trim()
      : null;
  const initialTab = parseTabParam(resolvedParams.tab);

  return (
    <JobMatchingWorkspace
      initialAnalysisId={initialAnalysisId}
      initialTab={initialTab}
    />
  );
}
