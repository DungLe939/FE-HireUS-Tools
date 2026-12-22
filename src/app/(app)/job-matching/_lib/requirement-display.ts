// Nhóm import kiểu dữ liệu Job Matching và từ điển nhãn tiếng Việt dùng chung cho hiển thị tiêu chí.
import type {
  FulfillmentLevel, // Mức đáp ứng (công thức 2.0.0: 0 hoặc 1; tương thích cũ: 0.25, 0.5).
  ImportanceLevel, // Mức quan trọng của yêu cầu (`required` | `preferred` | `unspecified`).
  MatchingRequirement, // DTO một yêu cầu JD kèm các điều kiện con.
  RequirementCondition, // DTO một nhánh điều kiện con thuộc yêu cầu AND/OR/EXAMPLE.
} from "./job-matching-types";
import {
  CANONICAL_CODE_LABELS_VI, // Từ điển ánh xạ mã chuẩn KB sang tên tiếng Việt thân thiện.
  jobMatchingContent, // Chuỗi giao diện cố định của phân hệ Job Matching.
  KB_ENUM_LABELS_VI, // Nhãn tiếng Việt cho các giá trị enum chuẩn trong KB.
} from "../_content/vi";

// Các từ kỹ thuật cần giữ nguyên cách viết thường/hoa đặc thù ở ký tự đầu.
const PRESERVED_LOWERCASE_TOKENS = new Set([
  "npm",
  "pnpm",
  "yarn",
  "dbt",
  "uv",
  "k8s",
  "scikit-learn",
  "esbuild",
  "p99",
  "grpc",
  "vllm",
  "ios",
  "macos",
]);

// Thứ tự ưu tiên khi sắp xếp yêu cầu: thiếu nhiều đứng trước, cùng mức thì bắt buộc đứng trước.
const IMPORTANCE_RANK: Record<ImportanceLevel, number> = {
  required: 0,
  preferred: 1,
  unspecified: 2,
};

// 5 mã phẩm chất/thái độ chung (khớp với NON_SCORABLE_SOFT_SKILL_IDS ở Backend) để gom gọn các phiên cũ trên FE.
const LOW_SIGNAL_SOFT_SKILL_CODES = new Set([
  "SOFT_GROWTH_MINDSET",
  "SOFT_OWNERSHIP_PROACTIVE",
  "SOFT_WORK_ETHIC",
  "SOFT_ATTENTION_PRESSURE",
  "SOFT_CREATIVITY",
]);

// Các nhãn chuỗi thường gặp cho 5 phẩm chất/thái độ chung và điều kiện làm việc ở các phiên cũ trước 18/12/2026.
const LOW_SIGNAL_SOFT_SKILL_LABELS = new Set([
  "growth_mindset",
  "ownership_proactive",
  "work_ethic",
  "attention_pressure",
  "creativity",
]);

const LOW_SIGNAL_WORK_LABELS = new Set([
  "full_time",
  "part_time",
  "onsite",
  "remote",
  "hybrid",
  "permanent",
  "fixed_term",
  "contractor",
  "outsourced",
]);

// Nhận diện cụm khẩu hiệu chung "clean code" nhưng giữ lại "Clean Architecture" / "Dependency Injection".
const GENERIC_CLEAN_CODE_RE =
  /^(clean\s*code|writing\s+clean\s+code|code\s+sạch|viết\s+code\s+sạch|readable\s+code|maintainable\s+code|well[-\s]structured\s+code|clean,\s*(readable|maintainable)(\s+and\s+\w+)?\s+code)$/i;
const CONCRETE_ARCH_RE =
  /\b(architecture|dependency\s+injection|solid|design\s+pattern|mvc|mvvm|di)\b/i;

// Kết quả chuẩn hóa hiển thị cho một yêu cầu JD trên giao diện người dùng cuối.
export interface FormattedRequirementDisplay {
  title: string;
  description: string | null;
  kind: "example" | "or" | "and" | "single";
  groupHint: string | null;
  groupHintDetail: string | null;
  cleanExplanation: string;
  downgradeNote: string | null;
}

// Cắt gọn tiêu đề theo ranh giới từ/dấu phẩy để tránh gãy chữ hoặc tiêu đề tràn nhiều dòng trên card.
function shortenTitleAtBoundary(text: string, maxLen = 48): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen);
  const commaIdx = slice.lastIndexOf(",");
  if (commaIdx >= 20) {
    return `${slice.slice(0, commaIdx).trim()}…`;
  }
  const spaceIdx = slice.lastIndexOf(" ");
  const cutIdx = spaceIdx >= 18 ? spaceIdx : maxLen - 1;
  return `${slice.slice(0, cutIdx).trim().replace(/[.,;:–—-]+$/, "")}…`;
}

// Rút gọn tiêu đề dài ở phía FE nếu dữ liệu lịch sử DB chưa có tiêu đề ngắn từ Backend.
function compactFallbackRequirementTitle(
  rawTitle: string,
  req: MatchingRequirement,
): { title: string; fallbackDesc: string | null } {
  const clean = rawTitle.trim().replace(/\s+/g, " ");
  const primaryCond = req.conditions.length === 1 ? req.conditions[0] : null;
  const fkey = primaryCond?.featureKey ?? req.conditions[0]?.featureKey ?? "";
  const canonicalCode = primaryCond?.canonicalCode ?? null;

  if (
    fkey === "experience.duration" ||
    fkey === "experience.management_duration"
  ) {
    const m = clean.match(
      /^(\d+(?:\.\d+)?\+?)\s*(years?|yrs?|năm|months?|tháng)\b\s*(.*)$/i,
    );
    if (m) {
      const unit =
        m[2].toLowerCase().startsWith("month") || m[2].toLowerCase() === "tháng"
          ? "tháng"
          : "năm";
      const numDisplay = m[1].endsWith("+") ? m[1] : `${m[1]}+`;
      const lower = clean.toLowerCase();
      let domain = "";
      if (/\bfront[-\s]?end\b/.test(lower)) domain = "Frontend ";
      else if (/\bback[-\s]?end\b/.test(lower)) domain = "Backend ";
      else if (/\bfull[-\s]?stack\b/.test(lower)) domain = "Fullstack ";
      else if (/\b(mobile|ios|android|flutter|react native)\b/.test(lower))
        domain = "Mobile ";
      else if (/\b(ai|machine learning|deep learning|nlp|llm)\b/.test(lower))
        domain = "AI / ML ";
      else if (/\bdata\b/.test(lower)) domain = "Dữ liệu ";
      else if (/\b(management|leadership|leading|quản lý)\b/.test(lower))
        domain = "quản lý ";
      return {
        title: `Kinh nghiệm ${domain}${numDisplay} ${unit}`.replace(/\s+/g, " "),
        fallbackDesc: clean,
      };
    }
  }

  if (
    fkey.startsWith("soft_skills.") &&
    canonicalCode &&
    CANONICAL_CODE_LABELS_VI[canonicalCode] &&
    clean.length > 42
  ) {
    return {
      title: CANONICAL_CODE_LABELS_VI[canonicalCode],
      fallbackDesc: clean,
    };
  }

  if (fkey === "languages.usage" && clean.length > 36) {
    const langMatch = clean.match(/^([^\s(]+(?:\s+[^\s(]+)?)\s*\((.+)\)$/);
    if (langMatch) {
      const lowerDetail = langMatch[2].toLowerCase();
      const shortQual = /\b(fluent|high proficiency|proficient|advanced|thành thạo)\b/.test(
        lowerDetail,
      )
        ? "thành thạo"
        : /\b(reading|đọc hiểu)\b/.test(lowerDetail) &&
            !/\b(speaking|giao tiếp)\b/.test(lowerDetail)
          ? "đọc hiểu kỹ thuật"
          : /\b(speaking|verbal|communication|giao tiếp)\b/.test(lowerDetail)
            ? "giao tiếp"
            : "chuyên môn";
      return {
        title: `${langMatch[1].trim()} (${shortQual})`,
        fallbackDesc: clean,
      };
    }
  }

  if (clean.length > 56) {
    return {
      title: shortenTitleAtBoundary(clean, 50),
      fallbackDesc: clean,
    };
  }

  return { title: clean, fallbackDesc: null };
}

// Kết quả trạng thái hiển thị cho từng nhánh điều kiện con bên trong một yêu cầu AND/OR.
export interface ConditionDisplayStatus {
  label: string;
  tone: "success" | "warning" | "neutral" | "danger";
  skipped: boolean;
}

// Từ điển tên ngoại ngữ tiếng Việt dùng khi chuẩn hóa nhãn JSON cũ ở nhóm `languages.usage`.
const LANGUAGE_DISPLAY_VI: Record<string, string> = {
  english: "Tiếng Anh",
  japanese: "Tiếng Nhật",
  korean: "Tiếng Hàn",
  chinese: "Tiếng Trung",
  vietnamese: "Tiếng Việt",
  french: "Tiếng Pháp",
  german: "Tiếng Đức",
};

// Viết hoa chữ cái đầu theo locale tiếng Việt nhưng giữ nguyên cụm kỹ thuật như vLLM, gRPC, camelCase.
function capitalizeNaturalStart(text: string): string {
  const firstWord = text.split(/[\s/(-]/, 1)[0] ?? "";
  if (
    /^[a-z]+[A-Z]/.test(firstWord) ||
    PRESERVED_LOWERCASE_TOKENS.has(firstWord.toLowerCase())
  ) {
    return text;
  }
  const firstChar = text.charAt(0);
  return `${firstChar.toLocaleUpperCase("vi-VN")}${text.slice(1)}`;
}

// Chuẩn hóa giá trị từ một JSON object thô sang nhãn dễ đọc cho người dùng cuối (tương thích dữ liệu cũ đã lưu).
function summarizeLegacyJsonValue(
  value: unknown,
  featureKey?: string | null,
): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value.trim() || null;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    const parts = value
      .map((item) => summarizeLegacyJsonValue(item, featureKey))
      .filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join(", ") : null;
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;

    if (
      featureKey === "education.gpa" ||
      ("score" in obj && "scale" in obj)
    ) {
      const scale = obj.scale ?? "?";
      return `GPA ${String(obj.score)}/${String(scale)}`;
    }

    if (featureKey === "languages.usage" || "language" in obj) {
      const rawLang =
        typeof obj.language === "string" ? obj.language.trim() : "";
      const langLabel =
        LANGUAGE_DISPLAY_VI[rawLang.toLowerCase()] ?? rawLang;
      const skillsText = Array.isArray(obj.skills)
        ? obj.skills
            .map((s) => String(s).trim())
            .filter(Boolean)
            .join(", ")
        : typeof obj.skills === "string"
          ? obj.skills.trim()
          : "";
      const levelRaw =
        typeof obj.level_raw === "string" ? obj.level_raw.trim() : "";

      const detailParts: string[] = [];
      if (skillsText && levelRaw) {
        if (skillsText.toLowerCase() === levelRaw.toLowerCase()) {
          detailParts.push(levelRaw);
        } else {
          detailParts.push(skillsText, levelRaw);
        }
      } else if (skillsText) {
        detailParts.push(skillsText);
      } else if (levelRaw) {
        detailParts.push(levelRaw);
      }

      const combined = detailParts.join(" - ");
      if (langLabel && combined) return `${langLabel} (${combined})`;
      if (langLabel || combined) return langLabel || combined;
    }

    if (
      featureKey === "work.on_call_shift" ||
      "shift_type_raw" in obj ||
      "frequency_raw" in obj
    ) {
      const shiftType =
        typeof obj.shift_type_raw === "string" ? obj.shift_type_raw.trim() : "";
      const frequency =
        typeof obj.frequency_raw === "string" ? obj.frequency_raw.trim() : "";
      const mainText =
        shiftType &&
        frequency &&
        frequency.toLowerCase() !== shiftType.toLowerCase()
          ? `${shiftType} (${frequency})`
          : shiftType || frequency || "Trực on-call / ngoài giờ";
      return obj.required === false ? `Không bắt buộc ${mainText}` : mainText;
    }

    if (
      featureKey === "evidence.portfolio" ||
      featureKey === "evidence.links" ||
      "kind" in obj ||
      "format_raw" in obj
    ) {
      const formatRaw =
        typeof obj.format_raw === "string" ? obj.format_raw.trim() : "";
      const kind = typeof obj.kind === "string" ? obj.kind.trim() : "";
      const qty =
        obj.quantity !== undefined &&
        obj.quantity !== null &&
        String(obj.quantity).trim() !== ""
          ? String(obj.quantity).trim()
          : "";
      const baseText =
        formatRaw &&
        kind &&
        !formatRaw.toLowerCase().includes(kind.toLowerCase())
          ? `${kind} (${formatRaw})`
          : formatRaw || kind;
      if (baseText) {
        return qty ? `${qty} ${baseText}` : baseText;
      }
    }

    if (
      featureKey === "experience.duration" ||
      featureKey === "experience.management_duration" ||
      featureKey === "work.commitment" ||
      "scope_raw" in obj ||
      "condition_raw" in obj
    ) {
      const amt = obj.amount;
      const unit = typeof obj.unit === "string" ? obj.unit : "";
      const mode =
        typeof obj.requirement_mode === "string" ? obj.requirement_mode : "";
      const rawScope =
        (typeof obj.scope_raw === "string" ? obj.scope_raw : "") ||
        (typeof obj.condition_raw === "string" ? obj.condition_raw : "");
      if (amt !== undefined && amt !== null) {
        const prefix =
          mode === "maximum"
            ? "Tối đa "
            : mode === "not_required"
              ? "Không bắt buộc "
              : "";
        return `${prefix}${String(amt)} ${unit} ${rawScope}`.trim();
      }
      if (rawScope.trim()) {
        return rawScope.trim();
      }
    }

    for (const key of [
      "name",
      "kind_raw",
      "format_raw",
      "kind",
      "raw",
      "label",
      "scope_raw",
      "condition_raw",
      "equivalence_raw",
      "summary",
      "description",
    ]) {
      const val = obj[key];
      if (val !== undefined && val !== null && String(val).trim() !== "") {
        const score = obj.score;
        const lvl = obj.level;
        const extra =
          score !== undefined && score !== null
            ? ` ${String(score)}`
            : lvl !== undefined && lvl !== null && String(lvl) !== ""
              ? ` ${String(lvl)}`
              : "";
        return `${String(val)}${extra}`.trim();
      }
    }
  }
  return null;
}

// Phát hiện và chuyển chuỗi JSON thô `{...}` / `[...]` (kể cả chuỗi nhiều object `{...}, {...}`) thành văn bản dễ đọc.
function formatRawJsonLabel(
  raw: string,
  featureKey?: string | null,
): string | null {
  const trimmed = raw.trim();
  const isObjectJson = trimmed.startsWith("{") && trimmed.endsWith("}");
  const isArrayJson = trimmed.startsWith("[") && trimmed.endsWith("]");
  if (!isObjectJson && !isArrayJson) {
    return null;
  }
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    return summarizeLegacyJsonValue(parsed, featureKey);
  } catch {
    // Trường hợp mảng giá trị nối bằng dấu phẩy kiểu `{"language":"vietnamese",...}, {"language":"english",...}`.
    if (trimmed.includes("{")) {
      const chunks = splitGroupParts(trimmed);
      if (chunks.length > 1) {
        const formattedChunks = chunks.map(
          (chunk) => formatRawJsonLabel(chunk, featureKey) ?? chunk,
        );
        return formattedChunks.join(", ");
      }
    }
    return null;
  }
}

// Tách các nhánh trong nhãn nhóm (`HOẶC`, `VÀ`, `·`, `,`) nhưng không cắt ngang qua dấu phẩy bên trong JSON `{...}` / `[...]`.
function splitGroupParts(body: string): string[] {
  const parts: string[] = [];
  let buf = "";
  let depth = 0;
  let inQuotes = false;
  let escaped = false;

  const pushBuf = () => {
    const clean = buf.trim();
    if (clean) parts.push(clean);
    buf = "";
  };

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];

    if (inQuotes) {
      buf += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inQuotes = false;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      buf += ch;
      continue;
    }

    if (ch === "{" || ch === "[") {
      depth += 1;
      buf += ch;
      continue;
    }
    if (ch === "}" || ch === "]") {
      depth = Math.max(0, depth - 1);
      buf += ch;
      continue;
    }

    if (depth === 0) {
      if (ch === "·" || ch === ",") {
        pushBuf();
        continue;
      }
      const rest = body.slice(i);
      const opMatch = rest.match(/^\s+(?:HOẶC|VÀ)\s+/);
      if (opMatch) {
        pushBuf();
        i += opMatch[0].length - 1;
        continue;
      }
    }

    buf += ch;
  }

  pushBuf();
  return parts;
}

/**
 * Chuyển nhãn thô từ Backend (ví dụ `full_time`, `growth_mindset`, `english`, `clean code` hoặc JSON cũ)
 * thành nhãn dễ đọc cho người dùng cuối mà không làm mất tên công nghệ gốc.
 */
export function humanizeToken(
  raw: string,
  canonicalCode?: string | null,
  featureKey?: string | null,
): string {
  const trimmed = raw.trim();
  if (!trimmed) return raw;

  const jsonHumanized = formatRawJsonLabel(trimmed, featureKey);
  if (jsonHumanized) {
    return capitalizeNaturalStart(jsonHumanized);
  }

  const lowerKey = trimmed.toLowerCase();
  if (KB_ENUM_LABELS_VI[lowerKey]) {
    return KB_ENUM_LABELS_VI[lowerKey];
  }

  // Nếu nhãn đang là mã snake_case hoặc UPPER_SNAKE_CASE thuần, ưu tiên tra canonicalCode trước khi làm mượt.
  const isRawCodeToken =
    (/^[a-z0-9_]+$/.test(trimmed) || /^[A-Z0-9_]+$/.test(trimmed)) &&
    trimmed.includes("_");
  if (isRawCodeToken) {
    if (canonicalCode && CANONICAL_CODE_LABELS_VI[canonicalCode]) {
      return CANONICAL_CODE_LABELS_VI[canonicalCode];
    }
    return capitalizeNaturalStart(trimmed.replace(/_/g, " ").toLowerCase());
  }

  return capitalizeNaturalStart(trimmed);
}

/**
 * Tách và dịch phần thân của nhãn yêu cầu nhóm (`OR` / `AND` / `[Ví dụ]`) đồng thời giữ nguyên
 * câu văn xuôi tự do ở yêu cầu `SINGLE`. Cũng tách hậu tố cảnh báo khỏi giải thích chính.
 */
export function formatRequirementDisplay(
  req: MatchingRequirement,
): FormattedRequirementDisplay {
  const c = jobMatchingContent.result;
  let body = (req.displayLabel ?? "").trim();

  const isExample = /^\[Ví dụ\]\s*/i.test(body);
  if (isExample) {
    body = body.replace(/^\[Ví dụ\]\s*/i, "").trim();
  }

  const isOrPrefix = /^\[Hoặc\]\s*/i.test(body);
  if (isOrPrefix) {
    body = body.replace(/^\[Hoặc\]\s*/i, "").trim();
  }

  const isGroup =
    isExample ||
    isOrPrefix ||
    req.logicOperator === "OR" ||
    req.logicOperator === "AND";

  let title: string;
  if (isGroup) {
    const parts = splitGroupParts(body);

    if (parts.length > 0) {
      title = parts
        .map((part) => {
          const matchedCond = req.conditions.find(
            (cond) =>
              cond.conditionLabel.trim().toLowerCase() === part.toLowerCase(),
          );
          return humanizeToken(
            part,
            matchedCond?.canonicalCode,
            matchedCond?.featureKey ?? req.conditions[0]?.featureKey,
          );
        })
        .join(" · ");
    } else {
      title = humanizeToken(body, null, req.conditions[0]?.featureKey);
    }
  } else {
    const singleCond = req.conditions.length === 1 ? req.conditions[0] : null;
    title = humanizeToken(
      body,
      singleCond?.canonicalCode ?? null,
      singleCond?.featureKey ?? req.conditions[0]?.featureKey ?? null,
    );
  }

  const kind: FormattedRequirementDisplay["kind"] = isExample
    ? "example"
    : req.logicOperator === "OR" || isOrPrefix
      ? "or"
      : req.logicOperator === "AND"
        ? "and"
        : "single";

  const groupHint =
    kind === "example"
      ? c.groupHintExample
      : kind === "or"
        ? c.groupHintOr
        : kind === "and"
          ? c.groupHintAnd
          : null;

  const groupHintDetail =
    kind === "example"
      ? c.groupHintExampleDetail
      : kind === "or"
        ? c.groupHintOrDetail
        : kind === "and"
          ? c.groupHintAndDetail
          : null;

  // Nếu Backend đã cung cấp mô tả tiếng Việt hoặc tiêu đề cũ quá dài -> tách phần mô tả xuống dưới tiêu đề ngắn.
  const explicitDesc = (req.requirementDescription ?? "").trim() || null;
  let description = explicitDesc;

  if (!isGroup) {
    const compacted = compactFallbackRequirementTitle(title, req);
    title = compacted.title;
    if (!description && compacted.fallbackDesc) {
      description = compacted.fallbackDesc;
    }
  } else if (title.length > 64) {
    if (!description) {
      description = title;
    }
    title = shortenTitleAtBoundary(title, 56);
  }

  if (
    description &&
    description.toLowerCase().replace(/[.!?]+$/, "") ===
      title.toLowerCase().replace(/[.!?]+$/, "")
  ) {
    description = null;
  }

  // Tách hậu tố hậu kiểm từ Backend (cả thông báo cũ 1.0.0 lẫn 2.0.0) thành hộp cảnh báo riêng.
  const rawExplanation = (req.assessmentExplanation ?? "").trim();
  let cleanExplanation = rawExplanation;
  let downgradeNote: string | null = null;
  const downgradeMatch = rawExplanation.match(
    /\s*\((Hệ thống (?:hạ về 0%|đánh dấu Chưa đạt) vì [^)]+)\)\s*$/,
  );
  if (downgradeMatch) {
    downgradeNote = downgradeMatch[1].replace(/\.$/, "");
    cleanExplanation = rawExplanation
      .slice(0, downgradeMatch.index)
      .trim();
  }

  return {
    title,
    description,
    kind,
    groupHint,
    groupHintDetail,
    cleanExplanation,
    downgradeNote,
  };
}

/**
 * Chuẩn hóa trạng thái của một nhánh con trong yêu cầu `AND`/`OR`.
 * Nếu nhóm `OR` đã có nhánh đạt khiến nhánh phụ không bị chấm (`null`), hiển thị "Không cần xét thêm"
 * thay vì "Chưa chấm" để tránh gây hiểu nhầm hệ thống bỏ sót.
 */
export function getConditionDisplayStatus(
  cond: RequirementCondition,
  req: MatchingRequirement,
): ConditionDisplayStatus {
  const c = jobMatchingContent.result;
  const hasMatchedSibling =
    req.logicOperator === "OR" &&
    (req.fulfillment === 1 ||
      req.conditions.some(
        (other) =>
          other.id !== cond.id &&
          other.fulfillment !== null &&
          other.fulfillment > 0,
      ));

  if (cond.fulfillment === null && hasMatchedSibling) {
    return {
      label: c.branchSkippedLabel,
      tone: "neutral",
      skipped: true,
    };
  }

  // Hiển thị nhị phân gọn: mọi giá trị < 1 (gồm 0, 0.25, 0.5 từ phiên cũ) đều là Chưa đạt.
  if (cond.fulfillment === 1) {
    return { label: c.statusMetLabel, tone: "success", skipped: false };
  }
  if (cond.fulfillment === null || cond.fulfillment === undefined) {
    return { label: c.statusUnevaluatedLabel, tone: "neutral", skipped: false };
  }
  return { label: c.statusUnmetLabel, tone: "danger", skipped: false };
}

// Tạo nhãn pill nhị phân ngắn gọn: Đạt / Chưa đạt / Chưa đánh giá (không hiển thị % từng tiêu chí).
export function formatFulfillmentBadge(
  value: FulfillmentLevel | null | undefined,
): string {
  const c = jobMatchingContent.result;
  if (value === 1) return c.statusMetLabel;
  if (value === null || value === undefined) return c.statusUnevaluatedLabel;
  return c.statusUnmetLabel;
}

/**
 * Sắp xếp danh sách yêu cầu theo chế độ nhị phân:
 * Chưa đạt đứng trước → Đạt đứng sau; trong mỗi nhóm xếp theo Bắt buộc → Ưu tiên → Linh hoạt.
 */
export function sortRequirementsForReview(
  items: readonly MatchingRequirement[],
): MatchingRequirement[] {
  return [...items].sort((a, b) => {
    const binA = a.fulfillment === 1 ? 1 : 0;
    const binB = b.fulfillment === 1 ? 1 : 0;
    if (binA !== binB) return binA - binB;

    const impA = IMPORTANCE_RANK[a.importance];
    const impB = IMPORTANCE_RANK[b.importance];
    if (impA !== impB) return impA - impB;

    return a.sortOrder - b.sortOrder;
  });
}

// Kiểm tra một điều kiện con có thuộc nhóm ngoài trọng tâm (điều kiện làm việc, 5 thái độ chung, khẩu hiệu clean code) hay không.
function isLowSignalCondition(
  cond: RequirementCondition,
  fallbackDisplayLabel: string,
): boolean {
  const fkey = cond.featureKey ?? "";
  const code = cond.canonicalCode ?? "";
  const rawLabel = (cond.conditionLabel || fallbackDisplayLabel)
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

  if (fkey.startsWith("work.")) {
    return true;
  }

  if (code && LOW_SIGNAL_SOFT_SKILL_CODES.has(code)) {
    return true;
  }

  if (
    fkey.startsWith("soft_skills.") &&
    LOW_SIGNAL_SOFT_SKILL_LABELS.has(rawLabel)
  ) {
    return true;
  }

  // Hỗ trợ nhận diện điều kiện làm việc ở các bản ghi cũ lưu dưới category='other'.
  if (
    LOW_SIGNAL_WORK_LABELS.has(rawLabel) ||
    /\b(full[-\s]?time|part[-\s]?time|toàn\s+thời\s+gian|bán\s+thời\s+gian)\b/i.test(
      rawLabel,
    )
  ) {
    return true;
  }

  if (
    (fkey === "skills.foundations" || code === "FOUND_CLEAN_CODE") &&
    !CONCRETE_ARCH_RE.test(rawLabel) &&
    GENERIC_CLEAN_CODE_RE.test(rawLabel)
  ) {
    return true;
  }

  return false;
}

/**
 * Nhận diện các mục ngoài trọng tâm trong các phiên cũ đã lưu (điều kiện làm việc,
 * 5 thái độ chung hoặc cụm khẩu hiệu "clean code") để gom gọn vào nhóm riêng ở cuối danh sách,
 * giúp màn hình ưu tiên hiển thị kỹ năng chuyên môn và kỹ năng mềm quan trọng mà không đổi điểm lịch sử.
 */
export function isLowSignalLegacyRequirement(req: MatchingRequirement): boolean {
  if (req.conditions.length === 0) return false;
  return req.conditions.every((cond) =>
    isLowSignalCondition(cond, req.displayLabel ?? ""),
  );
}
