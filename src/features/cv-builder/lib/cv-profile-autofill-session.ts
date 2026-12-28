import { applyProfileToEmptyCvFields } from "@/features/cv-builder/lib/cv-profile-autofill";
import type { CvDocument } from "@/features/cv-builder/types/cv-document";
import type { CvProfileData, CvProfileField } from "@/features/cv-builder/types/cv-profile";
import type { CvProfileAutoFillResult } from "@/features/cv-builder/lib/cv-profile-autofill";

// Token ràng buộc response với đúng CV và lượt effect đang còn hiệu lực.
export interface CvProfileAutoFillRequest {
  targetKey: string;
  version: number;
}

// Theo dõi request của một CV và bảo vệ cả trường người dùng đã xóa khi Profile còn tải.
export class CvProfileAutoFillSession {
  private targetKey: string | null = null;
  private version = 0;
  private readonly userEditedFields = new Set<CvProfileField>();
  private hasAppliedProfile = false;

  // Bắt đầu lượt đọc mới; đổi CV sẽ bỏ dấu chỉnh sửa thuộc CV trước.
  begin(targetKey: string): CvProfileAutoFillRequest {
    if (this.targetKey === null) {
      this.targetKey = targetKey;
    } else if (this.targetKey !== targetKey) {
      this.reset(targetKey);
    }

    this.version += 1;
    return { targetKey, version: this.version };
  }

  // Tạo ranh giới mới khi người dùng thay hẳn nguồn khởi tạo của CV mới.
  reset(targetKey: string): void {
    this.targetKey = targetKey;
    this.version += 1;
    this.userEditedFields.clear();
    this.hasAppliedProfile = false;
  }

  // Ghi nhớ field Profile đã được người dùng đổi, kể cả khi họ xóa lại thành chuỗi rỗng.
  markUserChanges(previous: CvDocument, next: CvDocument): void {
    for (const field of ["fullName", "email", "phone"] as const) {
      if (previous.personalInfo[field] !== next.personalInfo[field]) {
        this.userEditedFields.add(field);
      }
    }
  }

  // Chỉ xác nhận response nếu request vẫn thuộc CV và vòng đời hiện tại.
  isCurrent(request: CvProfileAutoFillRequest): boolean {
    return request.targetKey === this.targetKey && request.version === this.version;
  }

  // Vô hiệu hóa riêng request đang dọn dẹp, không hủy lượt mới hơn của cùng CV.
  invalidate(request: CvProfileAutoFillRequest): void {
    if (this.isCurrent(request)) {
      this.version += 1;
    }
  }

  // Áp dụng tối đa một response hợp lệ và luôn dùng document mới nhất tại thời điểm nhận.
  apply(
    request: CvProfileAutoFillRequest,
    document: CvDocument,
    profile: CvProfileData,
  ): CvProfileAutoFillResult | null {
    if (!this.isCurrent(request) || this.hasAppliedProfile) {
      return null;
    }

    this.hasAppliedProfile = true;
    return applyProfileToEmptyCvFields(
      document,
      profile,
      [...this.userEditedFields],
    );
  }
}
