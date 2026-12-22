/**
 * Kiểu dữ liệu phía Frontend cho phân hệ Job Matching & Skill Gap.
 *
 * Đối chiếu 1-1 với hợp đồng nguồn tại:
 * `backend/contracts/job-matching.openapi.yaml` (OpenAPI 3.0.3).
 * Không chỉnh sửa hay tách thành bản contract độc lập thứ hai ở Frontend.
 */

// Vòng đời trạng thái phiên phân tích trả về từ Backend (matching_analyses.status).
// Lưu ý: giá trị 'awaiting_confirmation' được giữ để tương thích các bản ghi lịch sử cũ trước quyết định 17/12/2026.
export type AnalysisStatus =
  | "extracting"
  | "awaiting_confirmation"
  | "incompatible_domain"
  | "matching"
  | "matched"
  | "extraction_failed"
  | "matching_failed";

// Kết quả kiểm tra tương thích hướng chuyên môn CV–JD theo BR-JM-01.
export type AlignmentStatus = "unknown" | "same" | "overlap" | "different";

// Phân loại độ phù hợp theo BR-JM-06 (lấy trực tiếp từ Backend, không tự tính lại trên FE).
export type ClassificationLevel = "red" | "yellow" | "green";

// 8 danh mục yêu cầu tuyển dụng trong bảng matching_requirements.
export type RequirementCategory =
  | "technical_skill"
  | "soft_skill"
  | "experience"
  | "project"
  | "education"
  | "foreign_language"
  | "evidence_link"
  | "other";

// Toán tử nhóm điều kiện.
export type DbLogicOperator = "SINGLE" | "AND" | "OR";

// Mức độ quan trọng theo BR-JM-03.
export type ImportanceLevel = "required" | "preferred" | "unspecified";

// Đúng 4 mức đáp ứng hợp lệ theo BR-JM-04.
export type FulfillmentLevel = 0 | 0.25 | 0.5 | 1;

// Phân loại chất lượng bằng chứng CV (FR-JM-13).
export type EvidenceType =
  | "keyword_only"
  | "practical_contribution"
  | "formal_credential";

// Phân loại nguyên nhân lỗ hổng trong Skill Gap (UC-JM-03).
export type CapabilityStatus =
  | "cv_presentation_gap"
  | "skill_deficit"
  | "undetermined";

// Nguồn đối chiếu hồ sơ cá nhân.
export type ProfileEvidenceSource =
  | "none"
  | "user_profile"
  | "user_achievement"
  | "both";

// Trạng thái sinh gợi ý Skill Gap (tách riêng kết quả chấm điểm theo FR-JM-30).
export type GenerationStatus = "pending" | "completed" | "failed";

// Một tệp CV PDF đã lưu trong bảng public.uploaded_cvs.
export interface UploadedCvItem {
  id: string;
  filename: string;
  fileSizeBytes: number;
  fileSha256: string;
  createdAt: string;
}

// Phản hồi sau khi tải lên CV PDF (POST /job-matching/cvs).
export interface UploadedCvResponse extends UploadedCvItem {
  pageCount: number;
  charCount: number;
  extractedTextPreview: string;
}

// Phản hồi danh sách CV PDF (GET /job-matching/cvs).
export interface ListUploadedCvsResponse {
  items: UploadedCvItem[];
}

// Bằng chứng trích dẫn nguyên văn trong CV cho từng điều kiện con.
export interface CvEvidence {
  id: string;
  cvSection: string;
  evidenceType: EvidenceType;
  cvQuote: string;
  spanStart: number | null;
  spanEnd: number | null;
}

// Điều kiện con bên trong một yêu cầu tuyển dụng.
export interface RequirementCondition {
  id: string;
  featureKey: string;
  canonicalCode: string | null;
  conditionLabel: string;
  targetValueText: string | null;
  fulfillment: FulfillmentLevel | null;
  sortOrder: number;
  evidences: CvEvidence[];
}

// Một yêu cầu tuyển dụng bóc tách từ JD kèm mức đáp ứng và bằng chứng.
export interface MatchingRequirement {
  id: string;
  category: RequirementCategory;
  displayLabel: string;
  requirementDescription?: string | null;
  logicOperator: DbLogicOperator;
  importance: ImportanceLevel;
  jdSection: string | null;
  jdQuote: string | null;
  jdSpanStart: number | null;
  jdSpanEnd: number | null;
  userEdited: boolean;
  fulfillment: FulfillmentLevel | null;
  assessmentExplanation: string | null;
  sortOrder: number;
  conditions: RequirementCondition[];
}

// Kết quả chấm điểm tổng hợp của phiên (tạo trực tiếp trên máy chủ khi chuyên môn tương thích).
export interface MatchingResult {
  rawScore: number;
  finalScore: number;
  hasRequiredGap: boolean;
  classification: ClassificationLevel;
  overallExplanation: string;
  scoringVersion: string;
  scoredAt: string;
}

// Liên kết tài liệu học tập kiểm chứng đi kèm gợi ý Skill Gap.
export interface RecommendedLink {
  id: string;
  title: string;
  providerName: string;
  url: string;
  relevanceNote: string | null;
  displayOrder: number;
}

// Gợi ý cải thiện cách trình bày CV hoặc lộ trình học tập cho một yêu cầu chưa đạt 1.00.
export interface SkillGapRecommendation {
  id: string;
  requirementItemId: string;
  capabilityStatus: CapabilityStatus;
  profileEvidenceSource: ProfileEvidenceSource;
  profileEvidenceNote: string | null;
  userConfirmedContext: string | null;
  cvPresentationAdvice: string | null;
  learningPlanAdvice: string | null;
  generationStatus: GenerationStatus;
  errorMessage: string | null;
  links: RecommendedLink[];
}

// Chế độ lưu trữ & quyền riêng tư khi khởi tạo phiên đối chiếu CV–JD.
export type PersistenceMode = "full" | "result_only" | "none";

// Bản tóm tắt một phiên phân tích hiển thị ở danh sách lịch sử (JM-F05).
export interface AnalysisSummaryItem {
  id: string;
  // Đánh dấu false với phiên riêng tư tạm trong phiên trình duyệt (chưa ghi vào DB).
  persisted?: boolean;
  status: AnalysisStatus;
  alignmentStatus: AlignmentStatus;
  cvTitle: string;
  jdTitle: string | null;
  jdCompany: string | null;
  finalScore: number | null;
  classification: ClassificationLevel | null;
  createdAt: string;
  updatedAt: string;
}

// Phản hồi danh sách lịch sử có phân trang (GET /job-matching/analyses).
export interface ListAnalysesResponse {
  items: AnalysisSummaryItem[];
  total: number;
  limit: number;
  offset: number;
}

// Chi tiết đầy đủ của một phiên phân tích (GET /job-matching/analyses/:id).
export interface AnalysisDetailResponse {
  id: string;
  persisted?: boolean;
  status: AnalysisStatus;
  alignmentStatus: AlignmentStatus;
  alignmentExplanation: string | null;
  extractionRevision: number;
  confirmedRevision: number | null;
  confirmedAt: string | null;
  kbVersion: string;
  cvSnapshot: {
    id: string;
    sourceType: "system_cv" | "uploaded_pdf";
    // ID tệp CV PDF gốc trong bảng uploaded_cvs (nếu có) để mở xem trực tiếp trên trình duyệt.
    uploadedCvId?: string | null;
    title: string;
    specialization: string | null;
    // Toàn văn CV trích xuất tại thời điểm phân tích để đối chiếu và tô sáng bằng chứng.
    rawText?: string;
    createdAt: string;
  };
  jobDescription: {
    id: string;
    sourceType: "text" | "pdf" | "image";
    title: string | null;
    company: string | null;
    specialization: string | null;
    rawText: string;
    createdAt: string;
  };
  result: MatchingResult | null;
  requirements: MatchingRequirement[];
  recommendations: SkillGapRecommendation[];
  createdAt: string;
  updatedAt: string;
}

// Dữ liệu đầu vào gửi từ form tạo phiên mới (JM-F01 -> POST /job-matching/analyses).
export interface CreateAnalysisInput {
  uploadedCvId?: string;
  cvFile?: File | null;
  jdText?: string;
  jdFile?: File | null;
  title?: string;
  company?: string;
  persistenceMode?: PersistenceMode;
}

// Xác nhận tình trạng năng lực của người dùng cho từng yêu cầu chưa đạt 1.00.
export interface SkillGapConfirmationInput {
  requirementId: string;
  capabilityStatus: CapabilityStatus;
  userConfirmedContext?: string | null;
}

// Body gửi tới endpoint sinh gợi ý cải thiện (POST /job-matching/analyses/:id/skill-gap).
export interface GenerateSkillGapRequest {
  confirmations?: SkillGapConfirmationInput[];
}

// Phản hồi từ endpoint sinh gợi ý Skill Gap.
export interface GenerateSkillGapResponse {
  analysisId: string;
  recommendations: SkillGapRecommendation[];
}

// Danh sách 23 mã chuyên môn chuẩn từ KB `01-job-context.json` (`job.specializations`) cho ô xác nhận/sửa.
export const SPECIALIZATION_OPTIONS: ReadonlyArray<{
  code: string;
  labelVi: string;
}> = [
  { code: "SPEC_BACKEND", labelVi: "Lập trình Backend" },
  { code: "SPEC_FRONTEND", labelVi: "Lập trình Frontend" },
  { code: "SPEC_FULLSTACK", labelVi: "Lập trình Fullstack" },
  { code: "SPEC_MOBILE", labelVi: "Lập trình Mobile" },
  { code: "SPEC_SOFTWARE_ENG", labelVi: "Kỹ sư Phần mềm chung" },
  { code: "SPEC_AI_ML", labelVi: "Kỹ sư AI / Học máy" },
  { code: "SPEC_DATA", labelVi: "Kỹ sư & Phân tích Dữ liệu" },
  { code: "SPEC_DATA_LABELING", labelVi: "Gán nhãn Dữ liệu (Data Labeling)" },
  { code: "SPEC_QA_TEST", labelVi: "Kiểm thử Phần mềm (QA/QC/Tester)" },
  { code: "SPEC_DEVOPS_CLOUD", labelVi: "DevOps / Cloud / Hệ thống" },
  { code: "SPEC_SECURITY", labelVi: "An toàn & An ninh mạng" },
  { code: "SPEC_NETWORK", labelVi: "Kỹ sư Mạng & Viễn thông" },
  { code: "SPEC_EMBEDDED_IOT", labelVi: "Nhúng, IoT & Tự động hóa" },
  { code: "SPEC_GAME", labelVi: "Phát triển & Thiết kế Game" },
  { code: "SPEC_IT_SUPPORT", labelVi: "IT Helpdesk / Hỗ trợ Kỹ thuật" },
  { code: "SPEC_PRODUCT_BA_PM", labelVi: "BA / Product / Quản lý Dự án IT" },
  { code: "SPEC_SOLUTION_ARCH", labelVi: "Kiến trúc sư Giải pháp / Technical Leader" },
  { code: "SPEC_IT_COMTOR", labelVi: "Biên phiên dịch IT (IT Comtor / BrSE)" },
  { code: "SPEC_UI_UX_DESIGN", labelVi: "Thiết kế UI/UX" },
  { code: "SPEC_GRAPHIC_MEDIA", labelVi: "Thiết kế Đồ họa & Đa phương tiện" },
  { code: "SPEC_SALES_IT", labelVi: "Kinh doanh / Bán hàng IT & B2B" },
  { code: "SPEC_MARKETING_ECOM", labelVi: "Marketing & Thương mại điện tử" },
  { code: "SPEC_NON_IT_OTHER", labelVi: "Ngành nghề khác ngoài IT" },
] as const;

// Tra nhãn tiếng Việt dễ đọc của mã chuyên môn SPEC_*; nếu mã lạ thì giữ nguyên mã gốc.
export function getSpecializationLabel(code: string | null | undefined): string {
  if (!code) return "Chưa xác định";
  const found = SPECIALIZATION_OPTIONS.find((item) => item.code === code);
  return found ? `${found.labelVi} (${found.code})` : code;
}
