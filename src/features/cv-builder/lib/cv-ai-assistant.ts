import { updateCvItem } from "@/features/cv-builder/lib/cv-document-operations";
import type { CvDocument } from "@/features/cv-builder/types/cv-document";

/** Chế độ hỗ trợ nội dung CV; STAR chỉ áp dụng cho kinh nghiệm và dự án. */
export type CvAiMode = "guidance" | "star";

/** Định danh chính xác vùng dữ liệu mà người dùng đang yêu cầu hỗ trợ. */
export type CvAiTargetRef =
  | { type: "summary" }
  | { type: "education"; id: string }
  | { type: "experience"; id: string }
  | { type: "project"; id: string }
  | { type: "skill"; id: string };

/** Target contract chỉ mô tả đúng field đang được gửi, không nhận JSON path tùy ý. */
export type CvAiSuggestionTarget =
  | { section: "summary"; itemId: null; field: "summary" }
  | { section: "education"; itemId: string; field: "details" }
  | { section: "experience"; itemId: string; field: "description" }
  | { section: "project"; itemId: string; field: "description" }
  | { section: "skill"; itemId: string; field: "name" };

/** Mỗi response suggestion có ID riêng để review nhiều mục độc lập. */
export interface CvAiAssistantSuggestion {
  id: string;
  target: CvAiSuggestionTarget;
  replacementText: string;
}

/** Mô tả nội bộ cho giao diện; cấu trúc này không phải REST API contract. */
export interface CvAiTargetSnapshot {
  ref: CvAiTargetRef;
  label: string;
  sourceText: string;
  context: Readonly<Record<string, string>>;
  fingerprint: string;
}

/** Request gợi ý theo một field, không chứa thông tin liên hệ hoặc toàn CvDocument. */
export interface CvAiFieldSuggestionRequest {
  mode: CvAiMode;
  targetType: CvAiTargetRef["type"];
  target: CvAiSuggestionTarget;
  context: Readonly<Record<string, string>>;
  // Giữ yêu cầu tự do của người dùng cùng context tối thiểu đã chọn.
  prompt?: string;
}

/** Request tư vấn tổng thể không có target để Backend không tạo replacement giả. */
export interface CvAiGeneralAdviceRequest {
  targetType: "general";
  target: null;
  prompt: string;
  context: Readonly<{ cvOverview: string }>;
}

/** Hợp request field với operation tổng thể có contract riêng. */
export type CvAiAssistantRequest =
  | CvAiFieldSuggestionRequest
  | CvAiGeneralAdviceRequest;

/** Kết quả đã chuẩn hóa để UI hiển thị bằng text, không diễn giải HTML từ dịch vụ. */
export interface CvAiAssistantResponse {
  message: string;
  suggestions: CvAiAssistantSuggestion[];
}

/** Đề xuất chờ duyệt được giữ riêng khỏi CvDocument cho tới khi người dùng xác nhận. */
export interface CvAiInlineSuggestion {
  id: string;
  scopeKey: string;
  mode: CvAiMode;
  target: CvAiTargetSnapshot;
  replacementText: string;
  editedText: string;
  status: "pending" | "applied" | "dismissed" | "stale" | "undone";
  undoFingerprint?: string;
  notice?: string;
}

/** Kết quả định tuyến chỉ dùng target ID người dùng đã chọn, không tự đoán mục từ prompt. */
export type CvAiPromptRouteResult =
  | { status: "ready"; mode: CvAiMode; target: CvAiTargetSnapshot }
  | { status: "target-required" }
  | { status: "missing-content" }
  | { status: "star-target-required" };

/** Kết quả phân giải prompt để không gửi targetType do giao diện tự chọn hoặc đoán bừa. */
export type CvAiPromptResolution =
  | { status: "ready"; mode: CvAiMode; targets: CvAiTargetSnapshot[] }
  | { status: "general"; mode: CvAiMode }
  | { status: "unclear"; mode: CvAiMode }
  | { status: "missing-content"; mode: CvAiMode }
  | { status: "star-target-required"; mode: CvAiMode }
  | { status: "too-many-targets"; mode: CvAiMode; limit: number };

/** Giới hạn fan-out theo rate limit 5 request/phút trong contract Backend hiện tại. */
export const CV_AI_MAX_TARGETS_PER_PROMPT = 5;
const CV_AI_GENERAL_OVERVIEW_LIMIT = 7000;

/** Kết quả apply giúp giao diện phân biệt cập nhật thành công, dữ liệu cũ và văn bản rỗng. */
export type CvAiApplyResult =
  | { status: "applied"; document: CvDocument }
  | { status: "stale"; reason: "source-changed" | "target-deleted" }
  | { status: "empty-suggestion" };

/** Tạo fingerprint ổn định từ riêng dữ liệu được gửi để phát hiện gợi ý đã cũ. */
function createTargetFingerprint(context: Readonly<Record<string, string>>): string {
  return JSON.stringify(context);
}

/** Tạo snapshot cho một vùng được hỗ trợ mà không đưa tên, email hoặc số điện thoại vào ngữ cảnh. */
export function getCvAiTargetSnapshots(
  document: CvDocument,
  mode: CvAiMode,
): CvAiTargetSnapshot[] {
  const snapshots: CvAiTargetSnapshot[] = [];

  if (mode === "guidance") {
    const context = { summary: document.summary };
    snapshots.push({
      ref: { type: "summary" },
      label: "Giới thiệu",
      sourceText: document.summary,
      context,
      fingerprint: createTargetFingerprint(context),
    });

    document.education.forEach((item, index) => {
      const context = {
        school: item.school,
        program: item.program,
        period: item.period,
        details: item.details,
      };
      snapshots.push({
        ref: { type: "education", id: item.id },
        label: `Học vấn ${index + 1}`,
        sourceText: item.details,
        context,
        fingerprint: createTargetFingerprint(context),
      });
    });

    document.skills.forEach((item, index) => {
      const context = { skill: item.name };
      snapshots.push({
        ref: { type: "skill", id: item.id },
        label: `Kỹ năng ${index + 1}`,
        sourceText: item.name,
        context,
        fingerprint: createTargetFingerprint(context),
      });
    });
  }

  document.experience.forEach((item, index) => {
    const context = {
      organization: item.organization,
      role: item.role,
      period: item.period,
      description: item.description,
    };
    snapshots.push({
      ref: { type: "experience", id: item.id },
      label: `Kinh nghiệm ${index + 1}: ${item.role || item.organization || "Chưa đặt tên"}`,
      sourceText: item.description,
      context,
      fingerprint: createTargetFingerprint(context),
    });
  });

  document.projects.forEach((item, index) => {
    const context = {
      name: item.name,
      technologies: item.technologies,
      description: item.description,
    };
    snapshots.push({
      ref: { type: "project", id: item.id },
      label: `Dự án ${index + 1}: ${item.name || "Chưa đặt tên"}`,
      sourceText: item.description,
      context,
      fingerprint: createTargetFingerprint(context),
    });
  });

  return mode === "star"
    ? snapshots.filter(
        (snapshot) =>
          snapshot.ref.type === "experience" || snapshot.ref.type === "project",
      )
    : snapshots;
}

/** Chuẩn hóa prompt để nhận diện chế độ STAR mà không dùng nội dung prompt để chọn target. */
function normalizeCvAiPromptText(value: string): string {
  return value
    .toLocaleLowerCase("vi")
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

/** Các cụm từ phải nêu rõ section; không dùng nội dung CV làm bằng chứng duy nhất để đoán ý định. */
const CV_AI_SECTION_MARKERS: ReadonlyArray<{
  type: CvAiTargetRef["type"];
  phrases: readonly string[];
}> = [
  {
    type: "summary",
    phrases: ["gioi thieu", "tom tat", "muc tieu nghe nghiep", "professional summary", "summary"],
  },
  { type: "education", phrases: ["hoc van", "giao duc", "education"] },
  {
    type: "experience",
    phrases: ["kinh nghiem", "phan cong viec", "experience", "work history"],
  },
  { type: "project", phrases: ["du an", "project", "projects"] },
  { type: "skill", phrases: ["ky nang", "skills", "skill"] },
];

/** Lấy tên định danh tối thiểu cho exact-match; mô tả tự do không được dùng để định tuyến. */
function getCvAiTargetIdentityValues(target: CvAiTargetSnapshot): string[] {
  switch (target.ref.type) {
    case "education":
      return [target.context.school, target.context.program].filter(Boolean);
    case "experience":
      return [target.context.organization, target.context.role].filter(Boolean);
    case "project":
      return [target.context.name].filter(Boolean);
    case "skill":
      return [target.context.skill].filter(Boolean);
    case "summary":
      return [];
  }
}

/** Tìm tên mục chỉ khi prompt nêu rõ; tên trùng nhiều loại mục được coi là mơ hồ. */
function findNamedCvAiTargets(
  normalizedPrompt: string,
  candidates: CvAiTargetSnapshot[],
): CvAiTargetSnapshot[] {
  return candidates.filter((target) =>
    getCvAiTargetIdentityValues(target).some((value) => {
      const normalizedValue = normalizeCvAiPromptText(value.trim());
      return normalizedValue.length >= 3 && normalizedPrompt.includes(normalizedValue);
    }),
  );
}

/** Phân giải mục từ section hoặc tên mục được nêu tường minh, hỗ trợ nhiều request theo contract đơn-mục. */
export function resolveCvAiPromptTargets(
  document: CvDocument,
  prompt: string,
): CvAiPromptResolution {
  const normalizedPrompt = normalizeCvAiPromptText(prompt.trim());
  const mode: CvAiMode = /(^|\W)star(\W|$)/u.test(normalizedPrompt) ? "star" : "guidance";
  const allTargets = getCvAiTargetSnapshots(document, mode);
  if (allTargets.every((target) => !target.sourceText.trim())) {
    return { status: "missing-content", mode };
  }

  const explicitTypes = CV_AI_SECTION_MARKERS.filter(({ phrases }) =>
    phrases.some((phrase) => normalizedPrompt.includes(phrase)),
  ).map(({ type }) => type);

  if (
    mode === "star" &&
    explicitTypes.some((type) => type !== "experience" && type !== "project")
  ) {
    return { status: "star-target-required", mode };
  }

  let resolvedTargets: CvAiTargetSnapshot[] = [];
  if (explicitTypes.length > 0) {
    const uniqueTypes = [...new Set(explicitTypes)];
    for (const type of uniqueTypes) {
      const candidates = allTargets.filter((target) => target.ref.type === type);
      const namedTargets = findNamedCvAiTargets(normalizedPrompt, candidates);
      resolvedTargets.push(...(namedTargets.length > 0 ? namedTargets : candidates));
    }
  } else {
    const namedTargets = findNamedCvAiTargets(normalizedPrompt, allTargets);
    const namedTypes = new Set(namedTargets.map((target) => target.ref.type));
    if (namedTypes.size > 1) {
      return { status: "unclear", mode };
    }
    resolvedTargets = namedTargets;
  }

  const uniqueTargets = resolvedTargets.filter(
    (target, index, targets) =>
      targets.findIndex((candidate) => getCvAiTargetKey(candidate.ref) === getCvAiTargetKey(target.ref)) ===
      index,
  );
  const contentTargets = uniqueTargets.filter((target) => target.sourceText.trim().length > 0);
  if (contentTargets.length === 0) {
    if (mode === "star" && explicitTypes.length === 0) {
      return { status: "star-target-required", mode };
    }
    if (uniqueTargets.length > 0 || explicitTypes.length > 0) {
      return { status: "missing-content", mode };
    }

    const mentionsWholeCv = /(^|\W)(cv|resume|resumes|curriculum vitae|ho so)(\W|$)/u.test(
      normalizedPrompt,
    );
    return { status: mentionsWholeCv ? "general" : "unclear", mode };
  }

  if (contentTargets.length > CV_AI_MAX_TARGETS_PER_PROMPT) {
    return {
      status: "too-many-targets",
      mode,
      limit: CV_AI_MAX_TARGETS_PER_PROMPT,
    };
  }

  return { status: "ready", mode, targets: contentTargets };
}

/** Định tuyến tới đúng target ID đã chọn và chỉ gửi mục có nội dung phù hợp lên Backend. */
export function routeCvAiPrompt(
  document: CvDocument,
  prompt: string,
  targetRef?: CvAiTargetRef,
): CvAiPromptRouteResult {
  const normalizedPrompt = normalizeCvAiPromptText(prompt);
  const mode: CvAiMode = /(^|\W)star(\W|$)/u.test(normalizedPrompt)
    ? "star"
    : "guidance";
  if (!targetRef) {
    return { status: "target-required" };
  }

  if (
    mode === "star" &&
    targetRef.type !== "experience" &&
    targetRef.type !== "project"
  ) {
    return { status: "star-target-required" };
  }

  const target = getCvAiTargetSnapshot(document, mode, targetRef);
  if (!target || !target.sourceText.trim()) {
    return { status: "missing-content" };
  }

  return { status: "ready", mode, target };
}

/** Thêm đề xuất mới nhưng giữ nguyên mọi đề xuất đang chờ ở các field khác. */
export function appendCvAiInlineSuggestion(
  current: readonly CvAiInlineSuggestion[],
  next: CvAiInlineSuggestion,
): CvAiInlineSuggestion[] {
  if (current.some((suggestion) => suggestion.id === next.id)) {
    return [...current];
  }
  return [...current, next];
}

/** Cập nhật một đề xuất theo ID mà không làm thay đổi các đề xuất còn lại. */
export function updateCvAiInlineSuggestion(
  current: readonly CvAiInlineSuggestion[],
  id: string,
  patch: Partial<Pick<CvAiInlineSuggestion, "editedText" | "status" | "undoFingerprint" | "notice">>,
): CvAiInlineSuggestion[] {
  return current.map((suggestion) =>
    suggestion.id === id ? { ...suggestion, ...patch } : suggestion,
  );
}

/** Tạo key cho select để cùng một section có thể có nhiều mục riêng biệt. */
export function getCvAiTargetKey(ref: CvAiTargetRef): string {
  return ref.type === "summary" ? ref.type : `${ref.type}:${ref.id}`;
}

/** Chuyển target nội bộ sang đường dẫn field duy nhất mà Backend cho phép trả về. */
export function getCvAiSuggestionTarget(ref: CvAiTargetRef): CvAiSuggestionTarget {
  switch (ref.type) {
    case "summary":
      return { section: "summary", itemId: null, field: "summary" };
    case "education":
      return { section: "education", itemId: ref.id, field: "details" };
    case "experience":
      return { section: "experience", itemId: ref.id, field: "description" };
    case "project":
      return { section: "project", itemId: ref.id, field: "description" };
    case "skill":
      return { section: "skill", itemId: ref.id, field: "name" };
  }
}

// Tạo context tổng thể có giới hạn, chỉ từ nội dung CV và loại bỏ thông tin liên hệ.
export function createCvAiGeneralAdviceRequest(
  document: CvDocument,
  prompt: string,
): CvAiGeneralAdviceRequest | null {
  const entries = [
    { label: "Giới thiệu", value: document.summary },
    ...document.education.slice(0, 8).map((item, index) => ({
      label: `Học vấn ${index + 1}`,
      value: [item.school, item.program, item.period, item.details].join(" · "),
    })),
    ...document.experience.slice(0, 8).map((item, index) => ({
      label: `Kinh nghiệm ${index + 1}`,
      value: [item.organization, item.role, item.period, item.description].join(" · "),
    })),
    ...document.projects.slice(0, 8).map((item, index) => ({
      label: `Dự án ${index + 1}`,
      value: [item.name, item.technologies, item.description].join(" · "),
    })),
    ...document.skills.slice(0, 12).map((item, index) => ({
      label: `Kỹ năng ${index + 1}`,
      value: item.name,
    })),
  ];
  const lines: string[] = [];

  for (const entry of entries) {
    const value = entry.value.trim().slice(0, 800);
    if (!value) {
      continue;
    }
    const line = `${entry.label}: ${value}`;
    const nextOverview = [...lines, line].join("\n");
    if (nextOverview.length > CV_AI_GENERAL_OVERVIEW_LIMIT) {
      break;
    }
    lines.push(line);
  }

  const cvOverview = lines.join("\n");
  const normalizedPrompt = prompt.trim();
  if (!cvOverview || !normalizedPrompt) {
    return null;
  }

  return {
    targetType: "general",
    target: null,
    prompt: normalizedPrompt,
    context: { cvOverview },
  };
}

/** Tìm snapshot theo ref và chế độ hiện hành, trả null nếu mục đã bị xóa hoặc không hợp lệ. */
export function getCvAiTargetSnapshot(
  document: CvDocument,
  mode: CvAiMode,
  ref: CvAiTargetRef,
): CvAiTargetSnapshot | null {
  return (
    getCvAiTargetSnapshots(document, mode).find(
      (snapshot) => getCvAiTargetKey(snapshot.ref) === getCvAiTargetKey(ref),
    ) ?? null
  );
}

/** Kiểm tra dữ liệu không tin cậy trước khi chuyển sang trạng thái kết quả của UI. */
export function normalizeCvAiAssistantResponse(
  value: unknown,
  expectedTarget: CvAiSuggestionTarget,
): CvAiAssistantResponse | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  const candidate = value as Record<string, unknown>;
  if (
    Object.keys(candidate).length !== 2 ||
    typeof candidate.message !== "string" ||
    candidate.message.trim().length === 0 ||
    candidate.message.length > 4000 ||
    !Array.isArray(candidate.suggestions) ||
    candidate.suggestions.length > 1
  ) {
    return null;
  }

  const suggestions: CvAiAssistantSuggestion[] = [];
  for (const rawSuggestion of candidate.suggestions) {
    if (
      typeof rawSuggestion !== "object" ||
      rawSuggestion === null ||
      Array.isArray(rawSuggestion)
    ) {
      return null;
    }
    const suggestion = rawSuggestion as Record<string, unknown>;
    const target = suggestion.target;
    if (
      Object.keys(suggestion).length !== 3 ||
      typeof suggestion.id !== "string" ||
      suggestion.id.trim().length === 0 ||
      suggestion.id.length > 128 ||
      typeof suggestion.replacementText !== "string" ||
      suggestion.replacementText.trim().length === 0 ||
      suggestion.replacementText.length > 2000 ||
      typeof target !== "object" ||
      target === null ||
      Array.isArray(target)
    ) {
      return null;
    }

    const targetRecord = target as Record<string, unknown>;
    if (
      Object.keys(targetRecord).length !== 3 ||
      targetRecord.section !== expectedTarget.section ||
      targetRecord.itemId !== expectedTarget.itemId ||
      targetRecord.field !== expectedTarget.field
    ) {
      return null;
    }
    suggestions.push({
      id: suggestion.id,
      target: expectedTarget,
      replacementText: suggestion.replacementText.trim(),
    });
  }

  return {
    message: candidate.message.trim(),
    suggestions,
  };
}

// Chỉ chuẩn hóa message tổng thể khi suggestions rỗng, không cho lời khuyên thành replacement.
export function normalizeCvAiGeneralAdviceResponse(
  value: unknown,
): CvAiAssistantResponse | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  if (
    Object.keys(candidate).length !== 2 ||
    typeof candidate.message !== "string" ||
    candidate.message.trim().length === 0 ||
    candidate.message.length > 4000 ||
    !Array.isArray(candidate.suggestions) ||
    candidate.suggestions.length !== 0
  ) {
    return null;
  }

  return { message: candidate.message.trim(), suggestions: [] };
}

/** Chỉ áp dụng văn bản sau xác nhận, đồng thời kiểm tra mục và nguồn vẫn đúng như lúc yêu cầu. */
export function applyCvAiSuggestion(
  document: CvDocument,
  mode: CvAiMode,
  ref: CvAiTargetRef,
  expectedFingerprint: string,
  editedText: string,
): CvAiApplyResult {
  if (editedText.trim().length === 0) {
    return { status: "empty-suggestion" };
  }

  const currentTarget = getCvAiTargetSnapshot(document, mode, ref);
  if (!currentTarget) {
    return { status: "stale", reason: "target-deleted" };
  }
  if (currentTarget.fingerprint !== expectedFingerprint) {
    return { status: "stale", reason: "source-changed" };
  }

  switch (ref.type) {
    case "summary":
      return { status: "applied", document: { ...document, summary: editedText } };
    case "education":
      return {
        status: "applied",
        document: {
          ...document,
          education: updateCvItem(document.education, ref.id, { details: editedText }),
        },
      };
    case "experience":
      return {
        status: "applied",
        document: {
          ...document,
          experience: updateCvItem(document.experience, ref.id, {
            description: editedText,
          }),
        },
      };
    case "project":
      return {
        status: "applied",
        document: {
          ...document,
          projects: updateCvItem(document.projects, ref.id, {
            description: editedText,
          }),
        },
      };
    case "skill":
      return {
        status: "applied",
        document: {
          ...document,
          skills: updateCvItem(document.skills, ref.id, { name: editedText }),
        },
      };
  }
}
