import type {
  AlignmentStatus,
  AnalysisStatus,
  CapabilityStatus,
  ClassificationLevel,
  DbLogicOperator,
  EvidenceType,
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

  // JM-F01: Chọn CV và nhập JD (tối giản 2 cột gọn nhẹ).
  create: {
    sectionLabel: "Tạo phiên đối chiếu mới",
    title: "Đối chiếu CV với JD",
    subtitle:
      "Chọn CV và dán mô tả công việc — AI sẽ tự tách tiêu đề, công ty và chấm điểm trong nền.",
    cvGroupLabel: "1. CV của bạn",
    cvModeSaved: "CV đã lưu",
    cvModeUpload: "Tải tệp mới",
    savedCvSelectLabel: "Chọn CV PDF đã lưu",
    noSavedCvs: "Chưa có CV PDF nào trong kho. Hãy tải lên tệp đầu tiên.",
    uploadToLibraryTitle: "Tải lên kho CV",
    uploadToLibraryButton: "Lưu vào kho CV",
    uploadingCv: "Đang lưu CV…",
    uploadSuccessPrefix: "Đã lưu vào kho CV:",
    cvDirectFileLabel: "Chọn hoặc kéo thả tệp CV PDF (tối đa 10 MB)",
    pdfOverviewLabel: "Xem trước CV",
    pdfOverviewToggleShow: "Mở xem trước",
    pdfOverviewToggleHide: "Thu gọn",
    pdfOverviewOpenNewTab: "Mở tab mới",
    pdfOverviewLoading: "Đang tải bản xem trước PDF…",
    pdfOverviewRetry: "Thử tải lại",
    pdfOverviewFallbackNote:
      "Nếu trình duyệt không hiển thị khung PDF, hãy bấm Mở tab mới.",
    pdfOverviewIframeTitlePrefix: "Xem trước tệp",
    savedCvPreviewButton: "Xem trước",
    savedCvHidePreviewButton: "Ẩn xem trước",
    jdGroupLabel: "2. Mô tả công việc (JD)",
    jdModeText: "Dán nội dung",
    jdModePdf: "Tải PDF",
    jdTextLabel: "Nội dung tin tuyển dụng (JD)",
    jdTextPlaceholder:
      "Dán toàn bộ mô tả công việc và yêu cầu ứng viên vào đây…",
    jdFileLabel: "Chọn hoặc kéo thả tệp JD PDF (tối đa 10 MB)",
    jdOptionalMetaSummary: "Đặt tên vị trí & công ty (tùy chọn — AI tự điền)",
    titleLabel: "Tiêu đề vị trí (tùy chọn)",
    titlePlaceholder: "Ví dụ: Backend / AI Intern",
    companyLabel: "Tên doanh nghiệp (tùy chọn)",
    companyPlaceholder: "Ví dụ: Công ty công nghệ ABC",
    submitButton: "Phân tích & Chấm điểm",
    submittingButton: "Đang gửi…",
    missingCvError: "Vui lòng chọn một CV đã lưu hoặc đính kèm tệp CV PDF.",
    missingJdError: "Vui lòng nhập nội dung JD hoặc đính kèm tệp JD PDF.",
    clearJdText: "Xóa nội dung",
    jdCharCountSuffix: "ký tự",
    privacyLabel: "Lưu trữ:",
    privacyShortFull: "Lưu đầy đủ",
    privacyShortResultOnly: "Chỉ lưu kết quả (nhanh)",
    privacyShortNone: "Không lưu (riêng tư)",
    privacyDescFull: "Lưu cả tệp PDF gốc và kết quả vào lịch sử.",
    privacyDescResultOnly: "Bỏ lưu tệp PDF gốc để xử lý nhanh hơn, giữ lịch sử và gợi ý cải thiện.",
    privacyDescNone: "Chỉ xem tạm trong phiên trình duyệt hiện tại, không lưu DB hay tệp.",
  },

  // Khung chi tiết 2 tab cho phiên đã chấm điểm xong (bỏ số thứ tự trùng với thanh tiến trình).
  tabs: {
    result: "Kết quả đối chiếu",
    skillGap: "Hướng cải thiện",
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

  // JM-F03: Kết quả đối chiếu & bằng chứng (FR-JM-17, BR-JM-05, BR-JM-06).
  result: {
    sectionLabel: "(02) Tổng quan kết quả",
    breakdownSectionLabel: "(03) Chi tiết đối chiếu",
    analyzedAtPrefix: "Phân tích lúc",
    finalScoreLabel: "Điểm phù hợp cuối",
    rawScoreLabel: "Điểm ban đầu",
    capCardLabel: "Quy tắc trần 79% (BR-JM-05)",
    capActiveText: "Đang chặn trần (thiếu yêu cầu bắt buộc)",
    capInactiveText: "Không bị chặn trần",
    capCalloutTitle: "Đang áp dụng trần điểm 79%",
    capPendingNote:
      "Chưa bị cắt điểm vì điểm hiện tại không vượt 79%; nếu vượt 79% khi vẫn thiếu yêu cầu bắt buộc, điểm cuối sẽ được giới hạn ở 79%.",
    explanationTitle: "Giải thích kết quả & khuyến nghị ứng tuyển",
    scoreDisclaimer:
      "Lưu ý: Điểm phản ánh bằng chứng có trong CV tại thời điểm phân tích, không phải xác suất được tuyển dụng.",
    breakdownTitle: "Vì sao bạn nhận được điểm này?",
    kpiMatchedLabel: "yêu cầu đáp ứng đầy đủ",
    kpiRequiredGapLabel: "yêu cầu bắt buộc cần bổ sung",
    kpiOptionalGapLabel: "yêu cầu ưu tiên & khác chưa đạt",
    requiredProgressPrefix: "Bắt buộc:",
    requiredProgressSuffix: "đạt",
    filterAll: "Tất cả",
    filterRequiredGaps: "Bắt buộc thiếu",
    filterOptionalGaps: "Ưu tiên thiếu",
    filterRequired: "Yêu cầu bắt buộc",
    filterGaps: "Chưa đạt 100%",
    filterMatched: "Đã đạt",
    searchPlaceholder: "Tìm kỹ năng, yêu cầu…",
    clearSearchLabel: "Xóa từ khóa tìm yêu cầu",
    categoryAllLabel: "Tất cả danh mục",
    expandAllLabel: "Mở rộng tất cả",
    collapseAllLabel: "Thu gọn tất cả",
    resetFiltersLabel: "Xóa bộ lọc",
    groupRequiredGaps: "Cần ưu tiên — Bắt buộc chưa đạt",
    groupOptionalGaps: "Điểm cộng — Ưu tiên & yêu cầu khác chưa đạt",
    groupMatched: "Đã đạt yêu cầu",
    groupLowSignalLegacy: "Mục ngoài trọng tâm (phiên cũ)",
    groupLowSignalHint:
      "Điều kiện làm việc, thái độ chung hoặc khẩu hiệu (vẫn nằm trong điểm của phiên cũ này; các phiên phân tích mới sẽ tự động bỏ qua).",
    downgradeBadge: "Chưa đủ bằng chứng",
    downgradeNoteTitle: "Lý do đánh dấu Chưa đạt:",
    requirementDescLabel: "Mô tả yêu cầu",
    explanationLabel: "Giải thích đối chiếu",
    evidenceLabel: "Bằng chứng từ CV",
    cvProofBoxLabel: "Bằng chứng trên CV",
    branchesLabel: "Các lựa chọn / điều kiện con",
    jdQuoteLabel: "Yêu cầu gốc trên JD",
    noEvidenceShort: "Không có — chưa tìm thấy câu trích dẫn đối chứng trong CV.",
    noCvEvidenceBoxText: "Không có — chưa tìm thấy câu trích dẫn đối chứng trong CV.",
    noJdEvidenceBoxText: "Không có trích dẫn gốc trên JD.",
    groupHintOr: "Đạt 1 là đủ",
    groupHintExample: "Ví dụ — đạt 1 là đủ",
    groupHintAnd: "Đạt tất cả",
    groupHintOrDetail:
      "Chỉ cần đạt 1 trong các lựa chọn — hệ thống dừng xét thêm khi đã có nhánh đạt.",
    groupHintExampleDetail:
      "Các công nghệ ví dụ minh họa — chỉ cần đạt 1 lựa chọn phù hợp.",
    groupHintAndDetail: "Cần đáp ứng đầy đủ tất cả các điều kiện bên dưới.",
    branchSkippedLabel: "Không cần xét thêm",
    scoringDetailsSummary: "Cách tính điểm & thông tin phiên",
    scoringWeightsLabel: "Cách tính điểm",
    scoringWeightsValue:
      "Số tiêu chí đạt / Tổng số tiêu chí (nhị phân Đạt / Chưa đạt, đồng trọng số)",
    scoringWeightsLegacyValue:
      "Phiên cũ (1.0.0): Bắt buộc ×2 · Ưu tiên & Linh hoạt ×1 · Trần 79%",
    scoringFormulaLabel: "Phiên bản công thức",
    scoringKbLabel: "Bộ tri thức (KB)",
    scoringExplanationLabel: "Giải thích tổng hợp từ hệ thống",
    footerDisclaimer:
      "Điểm chỉ phản ánh bằng chứng có trong CV tại thời điểm phân tích, không phải xác suất trúng tuyển. Ngưỡng phân loại: Đỏ dưới 50% · Vàng từ 50% đến dưới 80% · Xanh từ 80% trở lên.",
    noMatchedRows: "Không có tiêu chí nào khớp bộ lọc hoặc từ khóa hiện tại.",
    emptyResult: "Phiên phân tích này chưa có kết quả chấm điểm.",
    noEvidenceText: "Chưa tìm thấy trích dẫn chứng minh trong CV.",
    openSkillGapShort: "Cải thiện CV",
    openSkillGapButton: "Mở hướng cải thiện Skill Gap",
    nextStepTitle: "Bước tiếp theo: Cải thiện các tiêu chí chưa đạt",
    nextStepDesc:
      "Xác nhận tình trạng năng lực thực tế để nhận gợi ý cách viết CV rõ hơn hoặc lộ trình học tập kèm tài liệu có nguồn.",
    filterNeedWork: "Cần bổ sung",
    filterDone: "Đã đạt",
    statusMetLabel: "Đạt",
    statusUnmetLabel: "Chưa đạt",
    statusUnevaluatedLabel: "Chưa đánh giá",
    groupRequiredShort: "Bắt buộc",
    groupOptionalShort: "Ưu tiên & khác",
    sourceTabPdf: "PDF gốc",
    sourceTabCv: "CV",
    sourceTabJd: "JD",
    sourceOpenDrawerBtn: "Xem CV / JD gốc",
    sourceSearchToggle: "Tìm trong tài liệu",
    sourceFindInCvLink: "Tìm trong CV →",
    sourcePdfLoading: "Đang tải tệp PDF gốc…",
    sourcePdfRetry: "Thử tải lại",
    sourcePdfOpenNewTab: "Mở tab mới",
    sourceNoMatchShort: "Chưa có trích dẫn trong CV",
    sourceMatchedShort: "Đã tô sáng vị trí",
    improveCtaShort: "Cải thiện CV",
    exportLabel: "Tải báo cáo",
    exportButtons: { md: "Tải Markdown", json: "Tải JSON" },
    exportLoading: "Đang tải báo cáo…",
    newShortButton: "Mới",
    openSourceViewerButton: "Xem CV & JD",
    hideSourceViewerButton: "Ẩn CV & JD",
    viewInCvButton: "Xem trên CV",
    viewInJdButton: "Xem trên JD",
    compareInDocsButton: "So sánh trên CV & JD",
    sourceViewerTitle: "Đối chiếu CV & JD gốc",
    sourceViewerClose: "Đóng khung xem CV & JD",
    sourceTabBoth: "Cả hai",
    sourceSearchPlaceholder: "Tìm từ khóa trong CV / JD…",
    sourceClearSearch: "Xóa từ khóa tìm tài liệu",
    sourceActiveReqPrefix: "Đang xem:",
    sourceNoCvText:
      "Chưa có toàn văn CV từ máy chủ. Hãy khởi động lại Backend và tải lại trang (F5) để xem.",
    sourceNoJdText: "Chưa có nội dung JD gốc.",
    sourceQuoteFound: "Đã định vị trích dẫn",
    sourceQuoteNotFound:
      "Chưa định vị tự động được trích dẫn — hãy dùng ô tìm kiếm bên trên.",
    sourceNoEvidenceHint:
      "Chưa có trích dẫn trong CV — dùng nút tìm kiếm để kiểm tra trực tiếp.",
  },

  // JM-F04: Hướng cải thiện CV & lộ trình học Skill Gap (gọn nhẹ, thao tác nhanh).
  skillGap: {
    sectionLabel: "Hướng cải thiện",
    title: "Hướng cải thiện CV & học tập",
    subtitle:
      "Đánh dấu nhanh từng mục bạn đã biết hay cần học — có thể giữ mặc định để AI gợi ý chung ngay.",
    quickMarkLabel: "Chọn nhanh:",
    addNoteLabel: "+ Ghi chú",
    hideNoteLabel: "Ẩn ghi chú",
    statusShortKnown: "Đã biết",
    statusShortLearn: "Cần học",
    statusShortUnknown: "Chưa rõ",
    legacyGroupTitle: "Mục ngoài trọng tâm (phiên cũ)",
    noGapsTitle: "Không có yêu cầu nào cần bổ sung thêm",
    noGapsDesc:
      "Tất cả yêu cầu đánh giá trong phiên này đều đã đạt.",
    capabilityLabel: "Tình trạng năng lực thực tế",
    contextLabel: "Ngữ cảnh hoặc kinh nghiệm thực tế bạn muốn xác nhận thêm",
    contextPlaceholder:
      "Ví dụ: Đã dùng Docker Compose trong đồ án cuối kỳ nhưng chưa ghi vào phần dự án trên CV…",
    generateButton: "Tạo gợi ý cải thiện",
    generatingButton: "Đang tổng hợp gợi ý…",
    profileNotePrefix: "Đối chiếu hồ sơ:",
    cvAdviceTitle: "Gợi ý bổ sung cách trình bày CV",
    learningAdviceTitle: "Đề xuất học tập & thực hành",
    linksTitle: "Tài liệu tham khảo có nguồn",
    itemFailedPrefix: "Gặp lỗi khi tạo gợi ý cho mục này:",
    emptyPromptHint:
      "Đánh dấu nhanh tình trạng năng lực cho các mục bên dưới rồi bấm “Tạo gợi ý cải thiện”.",
    copyAdvice: "Sao chép gợi ý",
    copiedAdvice: "Đã sao chép",
    copySamples: "Chép mẫu câu",
    copyOneSample: "Chép câu",
    copiedShort: "Đã chép",
    copyLearningPlan: "Sao chép lộ trình",
    // Nhãn mặc định bằng tiếng Việt cho từng khối sau khi tách cấu trúc gợi ý Skill Gap.
    adviceSectionDefaults: {
      gap: "Điểm CV đang hụt",
      samples: "Mẫu câu gợi ý",
      evidence: "Minh chứng nên đính kèm",
      focus: "Kiến thức trọng tâm",
      practice: "Bài thực hành đề xuất",
      done: "Tiêu chí hoàn thành",
      honesty: "Lưu ý trung thực",
    },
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

// Nhãn phân loại kết quả theo BR-JM-06 (giữ nguyên title cho danh sách lịch sử và bổ sung verdict/guidance dễ đọc).
export const CLASSIFICATION_LABELS: Record<
  ClassificationLevel,
  { title: string; shortLabel: string; verdict: string; guidance: string }
> = {
  red: {
    title: "Đỏ — Ưu tiên cải thiện trước khi ứng tuyển",
    shortLabel: "Mức Đỏ",
    verdict: "Ưu tiên cải thiện trước khi nộp",
    guidance:
      "Nên bổ sung thêm bằng chứng và kỹ năng còn thiếu trên CV trước khi ứng tuyển vị trí này.",
  },
  yellow: {
    title: "Vàng — Cân nhắc ứng tuyển và bổ sung điểm thiếu",
    shortLabel: "Mức Vàng",
    verdict: "Đáng cân nhắc ứng tuyển",
    guidance:
      "CV đã có nhiều điểm phù hợp; nên bổ sung thêm các yêu cầu bắt buộc còn thiếu để tăng sức thuyết phục.",
  },
  green: {
    title: "Xanh — Đáp ứng tốt yêu cầu đánh giá",
    shortLabel: "Mức Xanh",
    verdict: "Đáp ứng tốt yêu cầu",
    guidance:
      "CV thể hiện đầy đủ bằng chứng cho các tiêu chí đánh giá của vị trí này.",
  },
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

// Nhãn mức độ quan trọng gọn nhẹ trên từng hàng; trọng số tách riêng ở mục chi tiết.
export const IMPORTANCE_LABELS: Record<ImportanceLevel, string> = {
  required: "Bắt buộc",
  preferred: "Ưu tiên",
  unspecified: "Linh hoạt",
};

// Nhãn trạng thái nhị phân (bỏ các mức trung gian 25% / 50%; phiên cũ 0.25/0.5 hiển thị thống nhất là Chưa đạt).
export const FULFILLMENT_SHORT_LABELS: Record<string, string> = {
  "1": "Đạt",
  "0.5": "Chưa đạt",
  "0.25": "Chưa đạt",
  "0": "Chưa đạt",
  null: "Chưa đánh giá",
};

// Từ điển chuẩn hóa các mã enum / snake_case từ Knowledge Base Backend sang tiếng Việt dễ đọc.
export const KB_ENUM_LABELS_VI: Record<string, string> = {
  // Nhóm học vấn (02-education.json)
  lower_secondary: "THCS",
  upper_secondary: "THPT",
  elementary_vocational: "Sơ cấp nghề",
  intermediate_vocational: "Trung cấp",
  college: "Cao đẳng",
  university: "Đại học",
  postgraduate: "Sau đại học",
  bachelor: "Cử nhân",
  engineer_degree: "Kỹ sư",
  master: "Thạc sĩ",
  doctorate: "Tiến sĩ",
  studying: "Đang theo học",
  final_year: "Sinh viên năm cuối",
  awaiting_degree: "Đang chờ bằng",
  fresh_graduate: "Mới tốt nghiệp",
  graduated: "Đã tốt nghiệp",

  // Nhóm kinh nghiệm & bối cảnh (03-experience.json)
  employment: "Đi làm chính thức",
  internship: "Thực tập",
  freelance: "Freelance",
  course_project: "Đồ án môn học",
  personal_project: "Dự án cá nhân",
  research: "Nghiên cứu",
  competition: "Cuộc thi / Hackathon",
  hackathon: "Hackathon",
  thesis: "Khóa luận tốt nghiệp",

  // Nhóm ngoại ngữ (04-language.json)
  english: "Tiếng Anh",
  japanese: "Tiếng Nhật",
  chinese: "Tiếng Trung",
  korean: "Tiếng Hàn",
  vietnamese: "Tiếng Việt",

  // Nhóm kỹ năng mềm (08-soft-skills.json)
  communication: "Giao tiếp & Trình bày",
  teamwork: "Làm việc nhóm & Phối hợp",
  problem_solving: "Tư duy logic & Giải quyết vấn đề",
  ownership_proactive: "Chủ động, Trách nhiệm & Ownership",
  growth_mindset: "Ham học hỏi & Tư duy phát triển",
  attention_pressure: "Cẩn thận, Quản lý thời gian & Chịu áp lực",
  stakeholder: "Phối hợp các bên liên quan",
  creativity: "Tư duy sáng tạo",
  work_ethic: "Trung thực & Đạo đức nghề nghiệp",
  team_mgmt: "Lãnh đạo & Quản lý đội nhóm",
  delegation: "Giao việc & Kiểm soát kết quả",
  mentoring: "Hướng dẫn & Mentoring",

  // Nhóm điều kiện làm việc (09-work-conditions.json)
  full_time: "Toàn thời gian",
  part_time: "Bán thời gian",
  onsite: "Làm việc tại văn phòng",
  remote: "Làm việc từ xa",
  hybrid: "Làm việc linh hoạt (Hybrid)",
  permanent: "Hợp đồng chính thức",
  fixed_term: "Hợp đồng xác định thời hạn",
  contractor: "Cộng tác viên / Hợp đồng dịch vụ",
  outsourced: "Outsource",

  // Nhóm minh chứng & sản phẩm (06-evidence.json)
  portfolio: "Portfolio",
  video_showreel: "Video demo / Showreel",
  video_demo: "Video demo",
  repo: "Kho mã nguồn (GitHub/GitLab)",
  repository: "Kho mã nguồn (GitHub/GitLab)",
};

// Bản đồ dự phòng từ canonicalCode chuẩn của KB sang nhãn tiếng Việt khi nhãn gốc vẫn ở dạng mã thô.
export const CANONICAL_CODE_LABELS_VI: Record<string, string> = {
  SOFT_COMMUNICATION: "Giao tiếp & Trình bày",
  SOFT_TEAMWORK: "Làm việc nhóm & Phối hợp",
  SOFT_PROBLEM_SOLVING: "Tư duy logic & Giải quyết vấn đề",
  SOFT_OWNERSHIP_PROACTIVE: "Chủ động, Trách nhiệm & Ownership",
  SOFT_GROWTH_MINDSET: "Ham học hỏi & Tư duy phát triển",
  SOFT_ATTENTION_PRESSURE: "Cẩn thận, Quản lý thời gian & Chịu áp lực",
  SOFT_STAKEHOLDER: "Phối hợp các bên liên quan",
  SOFT_CREATIVITY: "Tư duy sáng tạo",
  SOFT_WORK_ETHIC: "Trung thực & Đạo đức nghề nghiệp",
  LEAD_TEAM_MGMT: "Lãnh đạo & Quản lý đội nhóm",
  LEAD_DELEGATION: "Giao việc & Kiểm soát kết quả",
  LEAD_MENTORING: "Hướng dẫn & Mentoring",
  EV_PORTFOLIO: "Portfolio",
  EV_VIDEO_SHOWREEL: "Video demo / Showreel",
  EV_REPO: "Kho mã nguồn (GitHub/GitLab)",
  LINK_PORTFOLIO: "Link Portfolio cá nhân",
  LINK_GITHUB: "Link GitHub / GitLab",
  LINK_VIDEO_DEMO: "Link video / demo sản phẩm",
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
