import { AppShellPanel } from "@/components/shell/app-shell";
import { InterviewRoomClient } from "./InterviewRoomClient";

// Tiêu đề trang phòng phỏng vấn giọng nói theo lượt.
export const metadata = { title: "Phòng phỏng vấn — Luyện phỏng vấn" };

// Trang phòng phỏng vấn giọng nói theo lượt (/vmi/[sessionId]/room).
export default async function InterviewRoomPage(props: {
  params: Promise<{ sessionId: string }>;
}) {
  const { sessionId } = await props.params;
  return (
    <AppShellPanel>
      <InterviewRoomClient sessionId={sessionId} />
    </AppShellPanel>
  );
}
