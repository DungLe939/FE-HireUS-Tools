import { AppShell } from "@/components/app-shell/AppShell";
import { MicCheckClient } from "./MicCheckClient";

// Trang kiểm tra micro và loa cho một phiên phỏng vấn cụ thể (/vmi/[sessionId]/mic-check).
export default async function MicCheckPage(props: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await props.params;
  return (
    <AppShell activeSection="vmi">
      <MicCheckClient sessionId={sessionId} />
    </AppShell>
  );
}
