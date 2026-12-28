import type { CvPersonalInfo } from "@/features/cv-builder/types/cv-document";

// Projection nội bộ chỉ gồm các trường Profile đã được nêu làm ví dụ trong yêu cầu.
export type CvProfileField = "fullName" | "email" | "phone";

// Dữ liệu đã qua bước đọc cấu trúc; không đại diện schema hay API Profile của Backend.
export type CvProfileData = Partial<Pick<CvPersonalInfo, CvProfileField>>;

// Nguồn giúp UI phân biệt dữ liệu tài khoản thật với fixture tổng hợp trong Development.
export type CvProfileSource = "account" | "development-demo";
