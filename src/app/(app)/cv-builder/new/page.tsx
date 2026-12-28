import { CvBuilderWorkspace } from "@/features/cv-builder/components/cv-builder-workspace";

// Tạo một bản nháp rỗng mới trong workspace hiện tại, không nạp CV ví dụ tự động.
export default function NewCvBuilderPage() {
  return <CvBuilderWorkspace key="new-cv" />;
}
