import { AppShell } from "@/components/app-shell/AppShell";
import { InterviewRoomClient } from "./InterviewRoomClient";

// Trang phòng phỏng vấn giọng nói theo lượt (/vmi/[sessionId]/room).
export default async function InterviewRoomPage(props: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await props.params;
  return (
    <AppShell activeSection="vmi">
      <InterviewRoomClient sessionId={sessionId} />
    </AppShell>
  );
}
