// Các phân loại thành tựu khớp ràng buộc CHECK trong bảng public.user_achievements (migration 004).
export const ACHIEVEMENT_ITEM_TYPES = [
  "project",
  "experience",
  "award",
  "certification",
  "activity",
] as const;

// Nguồn tạo mục thành tựu khớp cột source_type trong Backend contract achievements-v1.md.
export const ACHIEVEMENT_SOURCE_TYPES = ["manual", "github"] as const;

export type AchievementItemType = (typeof ACHIEVEMENT_ITEM_TYPES)[number];
export type AchievementSourceType = (typeof ACHIEVEMENT_SOURCE_TYPES)[number];

// Ngưỡng độ dài Unicode code points đồng bộ với DTO Backend và schema PostgreSQL.
export const ACHIEVEMENT_LIMITS = {
  titleMaxCodePoints: 255,
  descriptionMaxCodePoints: 5000,
  roleMaxCodePoints: 150,
  githubRepoUrlMaxLength: 2048,
  repoDescriptionRawMaxCodePoints: 20_000,
  personalContributionMaxCodePoints: 5000,
  techStackMaxItems: 50,
  techStackItemMaxCodePoints: 50,
} as const;

// Bản ghi Achievement Library đầy đủ 14 trường theo contract Backend; các trường mở rộng là tùy chọn để tương thích dữ liệu cục bộ cũ.
export interface AchievementRecord {
  id: string;
  title: string;
  description: string;
  itemType?: AchievementItemType | null;
  sourceType?: AchievementSourceType;
  githubRepoUrl?: string | null;
  repoDescriptionRaw?: string | null;
  role?: string | null;
  techStack?: string[];
  personalContribution?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

// Payload tạo mới gửi lên POST /api/v1/achievements hoặc Development Storage (không chứa id hay userId).
export interface AchievementCreateInput {
  title: string;
  description?: string;
  itemType?: AchievementItemType | null;
  sourceType?: AchievementSourceType;
  githubRepoUrl?: string | null;
  repoDescriptionRaw?: string | null;
  role?: string | null;
  techStack?: string[];
  personalContribution?: string | null;
  startDate?: string | null;
  endDate?: string | null;
}

// Payload cập nhật từng phần gửi lên PATCH /api/v1/achievements/:id; chỉ gồm các trường thực sự thay đổi.
export type AchievementPatchInput = Partial<AchievementCreateInput>;

// Giữ alias AchievementInput để tương thích với các module và test hiện có.
export type AchievementInput = AchievementCreateInput;

// Bộ lọc tùy chọn cho endpoint liệt kê GET /api/v1/achievements.
export interface AchievementListFilter {
  itemType?: AchievementItemType;
  sourceType?: AchievementSourceType;
}
