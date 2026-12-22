import { AppShellPanel } from "@/components/shell/app-shell";
import { MicCheckClient } from "./MicCheckClient";

// Tiêu đề trang bước kiểm tra micro và loa trước khi vào phòng phỏng vấn.
export const metadata = { title: "Kiểm tra thiết bị — Luyện phỏng vấn" };

// Trang kiểm tra micro và loa cho một phiên phỏng vấn cụ thể (/vmi/[sessionId]/mic-check).
export default async function MicCheckPage(props: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await props.params;
  return (
    <AppShellPanel>
      <MicCheckClient sessionId={sessionId} />
    </AppShellPanel>
  );
}
