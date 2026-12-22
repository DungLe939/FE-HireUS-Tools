import { createCvItemId } from "@/features/cv-builder/lib/cv-document-operations";
import type { CvAchievementItem } from "@/features/cv-builder/types/cv-document";
import type { AchievementRecord } from "@/features/cv-builder/types/achievement";

// Tạo bản sao giá trị mới cho CV, có ID riêng và không giữ tham chiếu tới Achievement Library.
export function createCvAchievementSnapshot(source: AchievementRecord): CvAchievementItem {
  return {
    id: createCvItemId("achievement"),
    title: source.title,
    description: source.description,
  };
}
