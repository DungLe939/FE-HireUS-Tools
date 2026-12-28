import { AppShellPanel } from "@/components/shell/app-shell";
import { ReportClient } from "./ReportClient";

// Tiêu đề trang báo cáo đánh giá sau buổi phỏng vấn thử.
export const metadata = { title: "Báo cáo đánh giá — Luyện phỏng vấn" };

// Trang xử lý đánh giá và báo cáo chi tiết buổi phỏng vấn (/vmi/[sessionId]/report).
export default async function ReportPage(props: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await props.params;
  return (
    <AppShellPanel>
      <ReportClient sessionId={sessionId} />
    </AppShellPanel>
  );
}
