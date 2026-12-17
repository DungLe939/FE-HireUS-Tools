import type {
  AlignmentStatus,
  AnalysisStatus,
  CapabilityStatus,
  ClassificationLevel,
  DbLogicOperator,
  EvidenceType,
  FulfillmentLevel,
  GenerationStatus,
  ImportanceLevel,
  RequirementCategory,
} from "../_lib/job-matching-types";

// Toàn bộ văn bản, nhãn trạng thái và thông báo tiếng Việt cho các màn hình Job Matching & Skill Gap.
export const jobMatchingContent = {
  pageTitle: "Đối chiếu kỹ năng",
  historySectionLabel: "(01) Đối chiếu kỹ năng",
  historyTitle: "Lịch sử phân tích",
  newAnalysisButton: "Phân tích mới",
  loadingList: "Đang tải lịch sử phân tích…",
  loadingDetail: "Đang tải chi tiết phiên phân tích…",
  emptyHistory:
    "Chưa có phiên phân tích nào. Hãy tải CV PDF và dán mô tả công việc để bắt đầu.",
  emptyFilteredHistory: "Không có phiên phân tích nào khớp bộ lọc hiện tại.",
  retryLoadList: "Tải lại danh sách",
  retryLoadDetail: "Tải lại chi tiết",
  loginAgainLink: "Đăng nhập lại",
  untitledJob: "Tin tuyển dụng chưa đặt tiêu đề",
  searchPlaceholder: "Tìm theo vị trí, công ty hoặc CV…",
  clearSearchLabel: "Xóa từ khóa tìm kiếm",
  collapseHistoryLabel: "Thu gọn lịch sử",
  expandHistoryLabel: "Mở lịch sử",
  ephemeralBadge: "Tạm",
  ephemeralBanner:
    "Chế độ riêng tư: CV, JD và kết quả chỉ hiển thị tạm trong phiên trình duyệt này, không lưu vào cơ sở dữ liệu hay kho tệp.",
  ephemeralSkillGapNotice:
    "Tab Hướng cải thiện cần phiên được lưu trên hệ thống. Hãy chọn chế độ 'Chỉ lưu kết quả' hoặc 'Lưu đầy đủ' ở lần phân tích tiếp theo để sử dụng.",
  stepperSteps: [
    "1. Chọn CV & JD",
    "2. Kết quả đối chiếu",
    "3. Hướng cải thiện",
  ] as const,

  // Thông báo trạng thái xử lý bất đồng bộ cho AiProgressBanner.
  progress: {
    uploadingCvTitle: "Đang đọc và lưu CV PDF…",
    uploadingCvDesc:
      "Hệ thống đang trích xuất nội dung văn bản từ tệp PDF để kiểm tra trước.",
    extractingTitle: "Đang phân tích và chấm điểm CV–JD…",
    extractingDesc:
      "Máy chủ đang bóc tách yêu cầu, kiểm tra hướng chuyên môn và chấm điểm trực tiếp. Bước này thường mất khoảng 15–40 giây.",
    confirmingTitle: "Đang đối chiếu và chấm điểm phiên phân tích…",
    confirmingDesc:
      "Hệ thống đang áp dụng quy tắc tính điểm và tổng hợp giải thích chi tiết.",
    retryingTitle: "Đang chạy lại bước xử lý gặp lỗi…",
    retryingDesc: "Dữ liệu CV và JD đã lưu trước đó vẫn được giữ nguyên.",
    skillGapTitle: "Đang tổng hợp gợi ý cải thiện CV & tài liệu học tập…",
    skillGapDesc:
      "Kết quả điểm đã chấm ở tab Kết quả đối chiếu sẽ được giữ nguyên hoàn toàn.",
  },

  historyFilters: [
    { key: "all", label: "Tất cả" },
    { key: "processing", label: "Đang xử lý" },
    { key: "matched", label: "Đã chấm điểm" },
    { key: "incompatible", label: "Lệch chuyên môn" },
    { key: "failed", label: "Cần thử lại" },
  ] as const,

  // Nhãn cho hàng xử lý nền (Background Process Queue) ở cột trái và màn hình tiến trình.
  processQueue: {
    activeStripLabel: "tiến trình đang chạy nền",
    processStatusRunning: "Đang chạy nền",
    processCardSection: "(02) Tiến trình đang xử lý nền",
    processCardTitle: "Hệ thống đang xử lý CV & JD ở chế độ nền",
    processCardHint:
      "Bạn không cần giữ nguyên màn hình này — có thể bấm Tạo phân tích khác, mở lại các phiên đã chấm ở cột bên trái hoặc quay về Bảng điều khiển. Khi xử lý xong, thông báo nổi sẽ hiện nút mở ngay kết quả.",
    openProcessHint: "Xem chi tiết tiến trình",
    createAnotherWhileWaiting: "Gửi thêm job khác trong lúc chờ",
    backToDashboard: "Về bảng điều khiển",
    retryLocalFailed: "Thử lại",
    dismissLocalFailed: "Gỡ thẻ lỗi",
    queuedSuccessNotice:
      "Đã đưa vào hàng xử lý nền ở cột Lịch sử bên trái. Bạn có thể dán tiếp JD khác, xem phiên cũ hoặc chuyển trang khác trong lúc chờ.",
    viewQueuedProcess: "Xem tiến trình",
    backgroundRunningNotice:
      "Tác vụ của phiên này đang chạy ở chế độ nền. Bạn có thể tự do chuyển sang phiên khác hoặc làm việc khác trong lúc chờ kết quả.",
  },

  // JM-F01: Chọn CV và nhập JD.
  create: {
    sectionLabel: "(02) Thiết lập đầu vào",
    title: "Chọn CV và nhập mô tả công việc",
    subtitle:
      "Hệ thống sẽ bóc tách yêu cầu, kiểm tra tương thích hướng chuyên môn (BR-JM-01) và chấm điểm trực tiếp.",
    cvGroupLabel: "1. Nguồn CV (PDF tối đa 10 MB)",
    cvModeSaved: "Chọn CV đã tải lên",
    cvModeUpload: "Tải tệp CV PDF mới trực tiếp",
    savedCvSelectLabel: "Danh sách CV PDF trong tài khoản",
    noSavedCvs: "Chưa có CV PDF nào trong kho. Hãy tải lên tệp đầu tiên bên dưới.",
    uploadToLibraryTitle: "Hoặc tải nhanh tệp mới vào kho CV",
    uploadToLibraryButton: "Tải lên kho CV",
    uploadingCv: "Đang tải lên và đọc PDF…",
    uploadSuccessPrefix: "Đã lưu vào kho CV:",
    cvPreviewTitle: "Xem trước nội dung đọc từ PDF",
    cvDirectFileLabel: "Chọn tệp CV PDF từ máy",
    pdfOverviewLabel: "Xem trước CV",
    pdfOverviewToggleShow: "Mở xem trước",
    pdfOverviewToggleHide: "Thu gọn",
    pdfOverviewOpenNewTab: "Mở tab mới",
    pdfOverviewLoading: "Đang tải bản xem trước PDF…",
    pdfOverviewRetry: "Thử tải lại",
    pdfOverviewFallbackNote:
      "Nếu trình duyệt không hiển thị khung PDF, hãy bấm Mở tab mới.",
    pdfOverviewIframeTitlePrefix: "Xem trước tệp",
    savedCvPreviewButton: "Xem trước CV",
    savedCvHidePreviewButton: "Ẩn xem trước",
    jdGroupLabel: "2. Mô tả công việc (JD)",
    jdModeText: "Dán nội dung văn bản",
    jdModePdf: "Tải tệp JD định dạng PDF",
    jdTextLabel: "Nội dung tin tuyển dụng (JD)",
    jdTextPlaceholder:
      "Dán toàn bộ yêu cầu ứng viên, mô tả công việc và quyền lợi (nếu có) vào đây…",
    jdFileLabel: "Chọn tệp JD PDF từ máy (tối đa 10 MB)",
    titleLabel: "Tiêu đề vị trí (tùy chọn)",
    titlePlaceholder: "Ví dụ: Backend / AI Intern",
    companyLabel: "Tên doanh nghiệp (tùy chọn)",
    companyPlaceholder: "Ví dụ: Công ty công nghệ ABC",
    submitButton: "Phân tích & Chấm điểm",
    submittingButton: "Đang phân tích & chấm điểm…",
    missingCvError: "Vui lòng chọn một CV đã lưu hoặc đính kèm tệp CV PDF.",
    missingJdError: "Vui lòng nhập nội dung JD hoặc đính kèm tệp JD PDF.",
    clearJdText: "Xóa nội dung",
    jdCharCountSuffix: "ký tự",
    readinessPrefix: "Sẵn sàng gửi:",
    readinessCvMissing: "Chưa có nguồn CV",
    readinessJdMissing: "Chưa có nguồn JD",
    privacyGroupLabel: "3. Quyền riêng tư & lưu trữ",
    privacyModeFull: "Lưu đầy đủ (tệp PDF + lịch sử)",
    privacyModeResultOnly: "Chỉ lưu kết quả (không lưu tệp · nhanh hơn)",
    privacyModeNone: "Riêng tư (không lưu DB & tệp · nhanh hơn)",
    privacyDescFull:
      "Lưu tệp CV/JD gốc để xem lại hoặc dùng lại sau này cùng lịch sử phân tích (có thể chậm hơn khi tải tệp PDF mới lên máy chủ lưu trữ).",
    privacyDescResultOnly:
      "Bỏ tải tệp PDF gốc lên Storage để giảm ~40–60 giây chờ. Vẫn lưu kết quả vào lịch sử và hỗ trợ Thử lại / Hướng cải thiện.",
    privacyDescNone:
      "Xử lý hoàn toàn trong bộ nhớ tạm, không lưu tệp hay nội dung CV/JD vào hệ thống. Kết quả sẽ mất khi tải lại trang và không dùng được tab Hướng cải thiện.",
  },

  // Khung chi tiết 2 tab cho phiên đã chấm điểm xong.
  tabs: {
    result: "1. Kết quả đối chiếu",
    skillGap: "2. Hướng cải thiện",
  },

  // Màn hình thông báo trạng thái đặc biệt: lệch chuyên môn (BR-JM-01), lỗi cô lập (FR-JM-30) hoặc phiên lịch sử cũ.
  statusPanel: {
    incompatibleSectionLabel: "(03) Kiểm tra hướng chuyên môn (BR-JM-01)",
    incompatibleTitle: "CV và JD đang lệch hướng chuyên môn hoàn toàn",
    incompatibleDesc:
      "Hệ thống tạm dừng chấm điểm vì chuyên môn của CV và tin tuyển dụng không giao nhau. Hãy chọn lại một cặp CV hoặc JD phù hợp hơn để đánh giá chính xác.",
    cvSpecLabel: "Chuyên môn CV nhận diện",
    jdSpecLabel: "Chuyên môn JD nhận diện",
    chooseAnotherButton: "Chọn CV hoặc JD khác",
    failedSectionLabel: "(03) Cô lập lỗi xử lý (FR-JM-30)",
    extractionFailedTitle: "Chưa bóc tách được dữ liệu từ CV / JD",
    matchingFailedTitle: "Bước đối chiếu và chấm điểm AI gặp sự cố",
    failedDesc:
      "Dữ liệu đầu vào của bạn đã được lưu an toàn. Bạn có thể bấm thử lại ngay mà không cần tải lại tệp.",
    retryButton: "Thử lại bước bị lỗi",
    legacySectionLabel: "(03) Phiên lịch sử cũ",
    legacyTitle: "Phiên phân tích này thuộc luồng cũ trước khi bỏ bước xác nhận",
    legacyDesc:
      "Vui lòng tạo một phiên phân tích mới để hệ thống tự động phân tích và chấm điểm trực tiếp trong 1 bước.",
  },

  // JM-F03: Kết quả đối chiếu & bằng chứng (BR-JM-05, BR-JM-06).
  result: {
    sectionLabel: "(04) Kết quả đánh giá",
    finalScoreLabel: "Điểm phù hợp cuối",
    rawScoreLabel: "Điểm ban đầu",
    capCardLabel: "Quy tắc trần 79% (BR-JM-05)",
    capActiveText: "Đang chặn trần (thiếu yêu cầu bắt buộc)",
    capInactiveText: "Không bị chặn trần",
    explanationTitle: "Giải thích kết quả & khuyến nghị ứng tuyển",
    scoreDisclaimer:
      "Lưu ý: Điểm phản ánh bằng chứng có trong CV tại thời điểm phân tích, không phải xác suất được tuyển dụng.",
    breakdownTitle: "Bảng đối chiếu từng yêu cầu & bằng chứng CV",
    filterAll: "Tất cả",
    filterRequired: "Yêu cầu bắt buộc",
    filterGaps: "Chưa đạt 100%",
    noMatchedRows: "Không có tiêu chí nào khớp bộ lọc.",
    emptyResult:
      "Phiên phân tích này chưa có kết quả chấm điểm.",
    noEvidenceText: "Chưa tìm thấy trích dẫn chứng minh trong CV.",
    openSkillGapButton: "Mở hướng cải thiện Skill Gap",
    nextStepTitle: "Bước tiếp theo: Cải thiện các tiêu chí chưa đạt 100%",
    nextStepDesc:
      "Xác nhận tình trạng năng lực thực tế để nhận gợi ý cách viết CV rõ hơn hoặc lộ trình học tập kèm tài liệu có nguồn.",
  },

  // JM-F04: Hướng cải thiện CV & lộ trình học Skill Gap (UC-JM-03).
  skillGap: {
    sectionLabel: "(05) Cải thiện CV & Năng lực",
    title: "Phân tích khoảng trống & gợi ý cải thiện",
    subtitle:
      "Xác nhận năng lực thực tế để hệ thống phân biệt nội dung cần viết rõ hơn trên CV với kỹ năng cần học/thực hành thêm. Thông tin bổ sung không làm thay đổi điểm đã chấm.",
    noGapsTitle: "Không có yêu cầu nào cần bổ sung thêm",
    noGapsDesc:
      "Tất cả yêu cầu đánh giá trong phiên này đều đã đạt mức đáp ứng 100%.",
    capabilityLabel: "Tình trạng năng lực thực tế",
    contextLabel: "Ngữ cảnh hoặc kinh nghiệm thực tế bạn muốn xác nhận thêm",
    contextPlaceholder:
      "Ví dụ: Đã dùng Docker Compose trong đồ án cuối kỳ nhưng chưa ghi vào phần dự án trên CV…",
    generateButton: "Tạo / cập nhật gợi ý cải thiện",
    generatingButton: "Đang tổng hợp gợi ý & tài liệu…",
    profileNotePrefix: "Đối chiếu hồ sơ:",
    cvAdviceTitle: "Gợi ý bổ sung cách trình bày CV",
    learningAdviceTitle: "Đề xuất học tập & thực hành",
    linksTitle: "Tài liệu tham khảo có nguồn",
    itemFailedPrefix: "Gặp lỗi khi tạo gợi ý cho mục này:",
    emptyPromptHint:
      "Chọn tình trạng năng lực cho các yêu cầu bên dưới rồi bấm “Tạo / cập nhật gợi ý cải thiện” để nhận hướng dẫn chi tiết.",
    copyAdvice: "Sao chép gợi ý",
    copiedAdvice: "Đã sao chép",
  },
} as const;

// Nhãn hiển thị tiếng Việt và nhóm màu semantic cho trạng thái phiên phân tích.
export const ANALYSIS_STATUS_LABELS: Record<
  AnalysisStatus,
  { label: string; tone: "neutral" | "warning" | "success" | "danger" }
> = {
  extracting: { label: "Đang bóc tách", tone: "neutral" },
  awaiting_confirmation: { label: "Phiên cũ (chưa chấm)", tone: "neutral" },
  incompatible_domain: { label: "Lệch chuyên môn", tone: "warning" },
  matching: { label: "Đang chấm điểm", tone: "neutral" },
  matched: { label: "Đã chấm điểm", tone: "success" },
  extraction_failed: { label: "Lỗi bóc tách", tone: "danger" },
  matching_failed: { label: "Lỗi đối chiếu", tone: "danger" },
};

// Nhãn hiển thị mức tương thích hướng chuyên môn (BR-JM-01).
export const ALIGNMENT_STATUS_LABELS: Record<
  AlignmentStatus,
  { label: string; tone: "neutral" | "warning" | "success" | "danger" }
> = {
  same: { label: "Cùng hướng chuyên môn", tone: "success" },
  overlap: { label: "Giao nhau chuyên môn", tone: "warning" },
  different: { label: "Khác hướng hoàn toàn", tone: "danger" },
  unknown: { label: "Chưa rõ hướng chuyên môn", tone: "neutral" },
};

// Nhãn phân loại kết quả theo BR-JM-06 (lấy trực tiếp theo classification từ Backend).
export const CLASSIFICATION_LABELS: Record<
  ClassificationLevel,
  { title: string; shortLabel: string }
> = {
  red: { title: "Đỏ — Ưu tiên cải thiện trước khi ứng tuyển", shortLabel: "Mức Đỏ" },
  yellow: {
    title: "Vàng — Cân nhắc ứng tuyển và bổ sung điểm thiếu",
    shortLabel: "Mức Vàng",
  },
  green: { title: "Xanh — Đáp ứng tốt yêu cầu đánh giá", shortLabel: "Mức Xanh" },
};

// Nhãn tiếng Việt cho 8 danh mục yêu cầu JD.
export const REQUIREMENT_CATEGORY_LABELS: Record<RequirementCategory, string> = {
  technical_skill: "Kỹ năng kỹ thuật",
  soft_skill: "Kỹ năng mềm",
  experience: "Kinh nghiệm",
  project: "Dự án",
  education: "Học vấn",
  foreign_language: "Ngoại ngữ",
  evidence_link: "Liên kết minh chứng",
  other: "Yêu cầu khác",
};

// Nhãn mức độ quan trọng (BR-JM-03).
export const IMPORTANCE_LABELS: Record<ImportanceLevel, string> = {
  required: "Bắt buộc (×2)",
  preferred: "Ưu tiên (×1)",
  unspecified: "Không nêu rõ (×1)",
};

// Nhãn toán tử nhóm điều kiện.
export const LOGIC_OPERATOR_LABELS: Record<DbLogicOperator, string> = {
  SINGLE: "Đơn lẻ",
  AND: "Đáp ứng tất cả (Và)",
  OR: "Đạt một nhánh (Hoặc)",
};

// Nhãn phân loại bằng chứng trong CV (FR-JM-13).
export const EVIDENCE_TYPE_LABELS: Record<EvidenceType, string> = {
  practical_contribution: "Bằng chứng thực hành",
  formal_credential: "Bằng cấp & chứng chỉ",
  keyword_only: "Chỉ liệt kê từ khóa",
};

// Nhãn phân vùng trong CV.
export const CV_SECTION_LABELS: Record<string, string> = {
  projects_experience: "Dự án & Kinh nghiệm",
  education: "Học vấn",
  certifications: "Chứng chỉ & Giải thưởng",
  activities: "Hoạt động",
  skills: "Kỹ năng",
  header: "Thông tin chung",
  other: "Mục khác",
};

// Nhãn phân loại tình trạng năng lực cho Skill Gap (UC-JM-03).
export const CAPABILITY_STATUS_OPTIONS: ReadonlyArray<{
  value: CapabilityStatus;
  label: string;
}> = [
  {
    value: "cv_presentation_gap",
    label: "Đã có năng lực nhưng CV chưa viết rõ",
  },
  {
    value: "skill_deficit",
    label: "Chưa đủ năng lực, cần học/thực hành thêm",
  },
  {
    value: "undetermined",
    label: "Chưa xác định",
  },
] as const;

// Nhãn trạng thái sinh gợi ý Skill Gap.
export const GENERATION_STATUS_LABELS: Record<GenerationStatus, string> = {
  pending: "Đang chờ xử lý",
  completed: "Đã tạo gợi ý",
  failed: "Lỗi tạo gợi ý",
};

// Định dạng mức đáp ứng (0..1) sang phần trăm dễ đọc.
export function formatFulfillmentPercent(
  value: FulfillmentLevel | null | undefined,
): string {
  if (value === null || value === undefined) return "Chưa chấm";
  return `${Math.round(value * 100)}%`;
}

// Định dạng ngày giờ theo locale Việt Nam.
export function formatDateTimeVi(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
