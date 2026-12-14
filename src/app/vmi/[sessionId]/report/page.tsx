import { AppShell } from "@/components/app-shell/AppShell";
import { ReportClient } from "./ReportClient";

// Trang xử lý đánh giá và báo cáo chi tiết buổi phỏng vấn (/vmi/[sessionId]/report).
export default async function ReportPage(props: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await props.params;
  return (
    <AppShell activeSection="vmi">
      <ReportClient sessionId={sessionId} />
    </AppShell>
  );
}
