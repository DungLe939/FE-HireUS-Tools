import { CvBuilderWorkspace } from "@/features/cv-builder/components/cv-builder-workspace";

// Gắn ID vào Editor để nạp đúng CV đã lưu và remount sạch khi đổi sang bản CV khác.
export default async function SavedCvBuilderPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <CvBuilderWorkspace key={id} recordId={id} />;
}
