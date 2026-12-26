/**
 * Bộ phân tích và làm sạch nội dung gợi ý Skill Gap (`cvPresentationAdvice` và `learningPlanAdvice`).
 *
 * Hỗ trợ tương thích ngược 2 dạng dữ liệu mà không cần đổi schema DB hay chạy lại AI:
 * 1. Định dạng mới có xuống dòng `\n` và đầu mục chuẩn từ prompt mới.
 * 2. Định dạng cũ dồn thành 1 đoạn văn dài (ví dụ `- "..." - "..."`, danh sách ngăn cách `;`,
 *    câu lưu ý trung thực dính cuối đoạn, hoặc lọt tên biến nội bộ như `cv_projects_summary`).
 */

// Phân loại vai trò từng khối nội dung sau khi tách để component chọn đúng kiểu hiển thị (đoạn/card/list/callout).
export type AdviceSectionKind =
  | "gap"
  | "samples"
  | "evidence"
  | "focus"
  | "practice"
  | "done"
  | "honesty"
  | "paragraph";

// Cấu trúc một khối nội dung đã được tách sạch để `SkillGapAdviceCard` render.
export interface AdviceSection {
  kind: AdviceSectionKind; // Vai trò khối (ví dụ `samples` hiển thị thẻ trích dẫn có nút Chép câu).
  title: string | null; // Nhãn tiêu đề chuẩn tiếng Việt (vd "Mẫu câu gợi ý"), null nếu là đoạn tự do.
  contextHint: string | null; // Ghi chú bối cảnh trong ngoặc cạnh tiêu đề (vd "Gắn vào dự án Multimodal RAG...").
  items: string[]; // Danh sách đoạn văn, mẫu câu viết lại hoặc gạch đầu dòng thuộc khối này.
}

// Kết quả phân tích trọn vẹn một chuỗi gợi ý Skill Gap.
export interface ParsedAdviceResult {
  cleanedText: string; // Toàn văn đã lọc sạch tên biến nội bộ để dùng cho nút sao chép đầy đủ.
  sections: AdviceSection[]; // Các khối đã tách theo thứ tự xuất hiện ban đầu.
  copyableSamples: string[]; // Danh sách riêng các mẫu câu viết lại sạch để nút "Chép mẫu câu" dùng ngay.
}

// Token đầu ra của hàm `tokenizePlaceholders` để tô nổi các chỗ trống `[...]`.
export interface AdviceTextToken {
  type: "text" | "placeholder";
  value: string;
}

// Bảng thay thế tên khóa/thẻ XML nội bộ của prompt sang tiếng Việt tự nhiên.
// Thứ tự rất quan trọng: luôn khớp cụm có giới từ ("trong cv_projects_summary") TRƯỚC cụm đứng lẻ
// để tránh tạo câu lặp vụng ("trong phần dự án trong CV").
const LEAKED_TOKEN_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(trong|từ|ở)\s+`?cv_projects_summary`?/gi, "$1 CV của bạn"],
  [/`?cv_projects_summary`?/gi, "phần dự án trong CV"],
  [/`?cv_evidences`?/gi, "bằng chứng trong CV"],
  [/`?jd_quote`?/gi, "yêu cầu trong tin tuyển dụng"],
  [/`?target_role`?/gi, "vị trí mục tiêu"],
  [/`?content_summary`?/gi, "nội dung tài liệu"],
  [/`?profile_evidence_note`?/gi, "hồ sơ đã lưu"],
  [/`?user_confirmed_context`?/gi, "ghi chú của bạn"],
  [/`?capability_status`?/gi, "trạng thái năng lực"],
  [/<?`?CANDIDATE_LINKS`?>?/gi, "tài liệu tham khảo"],
  [/<?`?GAP_CONTEXT_JSON`?>?/gi, "thông tin đối chiếu"],
];

// Mô tả một quy tắc nhận diện đầu mục (nhãn tiếng Việt cố định + loại section tương ứng).
interface HeadingRule {
  kind: AdviceSectionKind; // Loại khối sẽ gán khi regex khớp.
  canonicalTitle: string; // Tiêu đề chuẩn ngắn gọn hiển thị trên giao diện.
  labelPattern: string; // Mẫu regex khớp phần nhãn (không phân biệt hoa/thường).
}

// Các nhãn đầu mục cho thẻ "Gợi ý bổ sung cách trình bày CV".
const CV_HEADING_RULES: ReadonlyArray<HeadingRule> = [
  {
    kind: "gap",
    canonicalTitle: "Điểm CV đang hụt",
    labelPattern: "(?:Điểm\\s+CV\\s+đang\\s+hụt|Điểm\\s+đang\\s+hụt|Lý\\s+do\\s+chưa\\s+đạt)",
  },
  {
    kind: "samples",
    canonicalTitle: "Mẫu câu gợi ý",
    labelPattern: "(?:Mẫu\\s+câu\\s+viết\\s+lại|Mẫu\\s+câu\\s+gợi\\s+ý|Gợi\\s+ý\\s+viết\\s+lại|Câu\\s+mẫu)",
  },
  {
    kind: "evidence",
    canonicalTitle: "Minh chứng nên đính kèm",
    labelPattern: "(?:Minh\\s+chứng\\s+nên\\s+đính\\s+kèm|Minh\\s+chứng\\s+đính\\s+kèm|Bằng\\s+chứng\\s+nên\\s+đính\\s+kèm)",
  },
  {
    kind: "honesty",
    canonicalTitle: "Lưu ý trung thực",
    labelPattern: "(?:Lưu\\s+ý\\s+trung\\s+thực|Lưu\\s+ý\\s+quan\\s+trọng|Lưu\\s+ý)",
  },
];

// Các nhãn đầu mục cho thẻ "Đề xuất học tập & thực hành".
const LEARNING_HEADING_RULES: ReadonlyArray<HeadingRule> = [
  {
    kind: "focus",
    canonicalTitle: "Kiến thức trọng tâm",
    labelPattern: "(?:Kiến\\s+thức\\s+trọng\\s+tâm(?:\\s+cần\\s+học\\s+trước)?|Trọng\\s+tâm\\s+cần\\s+học)",
  },
  {
    kind: "practice",
    canonicalTitle: "Bài thực hành đề xuất",
    labelPattern: "(?:Mini-?project|Bài\\s+thực\\s+hành|Dự\\s+án\\s+thực\\s+hành)(?:\\s*(?:\\/\\s*bài\\s+thực\\s+hành)?(?:\\s+\\d+\\s*[–\\-]\\s*\\d+\\s*ngày)?)?",
  },
  {
    kind: "done",
    canonicalTitle: "Tiêu chí hoàn thành",
    labelPattern: "(?:Tiêu\\s+chí\\s+hoàn\\s+thành(?:\\s*\\([^)]{1,40}\\))?|Definition\\s+of\\s+Done)",
  },
  {
    kind: "honesty",
    canonicalTitle: "Lưu ý trung thực",
    labelPattern: "(?:Lưu\\s+ý\\s+trung\\s+thực|Lưu\\s+ý\\s+quan\\s+trọng|Lưu\\s+ý)",
  },
];

// Nhận diện câu cảnh báo trung thực dính liền cuối đoạn văn (vd: ". Không ghi IELTS... khi chưa có chứng chỉ thật.").
const TRAILING_HONESTY_SENTENCE_REGEX =
  /([.!?])\s+((?:Tuyệt\s+đối\s+)?(?:Không|Đừng|Chưa)\s+(?:ghi|điền|thêm|nêu|bịa)\b[^.!?]*[.!?]?)$/i;

// Khớp tiền tố bullet ở đầu dòng (gạch ngang, dấu chấm tròn, dấu sao hoặc đánh số `1.`).
const LINE_BULLET_PREFIX_REGEX = /^(?:[-–—•*+]|\d+[.)])\s+/;

// Khớp placeholder cần người dùng tự điền dạng `[số liệu/tác động thật của bạn]` (2–90 ký tự).
const PLACEHOLDER_TOKEN_REGEX = /\[([^[\]\n]{2,90})\]/g;

// Khớp câu mẫu đặt trong dấu ngoặc kép thẳng ("...") hoặc ngoặc kép cong (“...”).
const QUOTED_SAMPLE_REGEX = /(?:^|[\s\-–—•*])["“]([^"”]{12,})["”]/g;

/**
 * Lọc sạch mọi tên biến nội bộ rò rỉ từ prompt (kể cả bọc backtick) và chuẩn hóa khoảng trắng/xuống dòng.
 * Dùng cho cả Frontend (làm đẹp dữ liệu cũ đã lưu DB) trước khi tách mục.
 */
export function cleanLeakedPromptTokens(text: string): string {
  // Chuẩn hóa `\r\n` -> `\n` để xử lý đồng nhất.
  let cleaned = text.replace(/\r\n?/g, "\n");
  for (const [pattern, replacement] of LEAKED_TOKEN_REPLACEMENTS) {
    cleaned = cleaned.replace(pattern, replacement);
  }
  return cleaned
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, "").trimStart())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Viết hoa nhẹ chữ cái đầu câu cho các ý ngắn sau khi tách dấu `;` (giữ nguyên tên kỹ thuật như `npm`, `k8s`).
 */
function normalizeListItemText(raw: string): string {
  const trimmed = raw
    .replace(LINE_BULLET_PREFIX_REGEX, "")
    .replace(/\s+/g, " ")
    .replace(/[;,\s]+$/g, "")
    .trim();
  return trimmed;
}

/**
 * Tách một chuỗi theo dấu `;` nằm NGOÀI cặp ngoặc đơn `(...)` để tránh cắt nhầm giải thích bên trong ngoặc.
 * Ví dụ: `"link GitHub (code; README); video demo"` -> `["link GitHub (code; README)", "video demo"]`.
 */
function splitByTopLevelSemicolon(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")" && depth > 0) {
      depth -= 1;
    } else if (ch === ";" && depth === 0) {
      const piece = normalizeListItemText(text.slice(start, i));
      if (piece) {
        parts.push(piece);
      }
      start = i + 1;
    }
  }

  const tail = normalizeListItemText(text.slice(start));
  if (tail) {
    parts.push(tail);
  }
  return parts;
}

/**
 * Tách một dòng văn bản cuối (nếu là câu nhắc không bịa kỹ năng/chứng chỉ) ra khỏi phần thân trước đó.
 */
function extractTrailingHonesty(
  text: string,
): { body: string; honesty: string | null } {
  const trimmed = text.trim();
  const match = trimmed.match(TRAILING_HONESTY_SENTENCE_REGEX);
  if (!match || match.index === undefined) {
    return { body: trimmed, honesty: null };
  }

  // Giữ lại dấu chấm câu kết thúc phần thân (ví dụ `...nếu có).`) và đẩy câu cảnh báo sang mục riêng.
  const body = trimmed.slice(0, match.index + match[1].length).trim();
  const honesty = match[2].trim();
  if (!body || !honesty) {
    return { body: trimmed, honesty: null };
  }
  return { body, honesty };
}

/**
 * Tách phần thân của mục `samples` thành các câu mẫu viết lại sạch (không còn dấu `- ` hay ngoặc kép bao ngoài).
 * Ưu tiên khớp cặp ngoặc kép `"..."` / `“...”` để xử lý cả chuỗi dính liền `- "..." - "..."` kiểu cũ.
 */
function parseSampleItems(rawBody: string): {
  samples: string[];
  extraContext: string | null;
} {
  const quotedSamples: string[] = [];
  const regex = new RegExp(QUOTED_SAMPLE_REGEX.source, "g");
  let match: RegExpExecArray | null = regex.exec(rawBody);
  while (match !== null) {
    const cleaned = match[1].replace(/\s+/g, " ").trim();
    if (cleaned) {
      quotedSamples.push(cleaned);
    }
    match = regex.exec(rawBody);
  }

  if (quotedSamples.length > 0) {
    // Nếu trước dấu ngoặc kép đầu tiên có câu dẫn ngắn (không phải dấu gạch ngang), tách làm gợi ý ngữ cảnh.
    const firstQuoteIdx = rawBody.search(/["“]/);
    const prefix =
      firstQuoteIdx > 0
        ? rawBody
            .slice(0, firstQuoteIdx)
            .replace(/[-–—•*:\s]+$/g, "")
            .trim()
        : "";
    return {
      samples: quotedSamples,
      extraContext: prefix.length >= 4 ? prefix : null,
    };
  }

  // Trường hợp câu mẫu không bọc ngoặc kép: tách theo từng dòng bullet (`- `, `• `, `1. `).
  const lines = rawBody
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const bulletLines = lines
    .filter((line) => LINE_BULLET_PREFIX_REGEX.test(line))
    .map((line) => normalizeListItemText(line))
    .filter(Boolean);

  if (bulletLines.length > 0) {
    return { samples: bulletLines, extraContext: null };
  }

  const single = rawBody.replace(/\s+/g, " ").trim();
  return {
    samples: single ? [single] : [],
    extraContext: null,
  };
}

/**
 * Tách phần thân của các mục liệt kê (`evidence`, `focus`, `practice`, `done`) thành mảng gạch đầu dòng gọn mắt.
 */
function parseBulletItems(rawBody: string): string[] {
  const lines = rawBody
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  // Ưu tiên 1: dữ liệu mới đã xuống dòng theo từng bullet `- ...`.
  const hasExplicitBullets = lines.some((line) =>
    LINE_BULLET_PREFIX_REGEX.test(line),
  );
  if (hasExplicitBullets) {
    return lines
      .map((line) => normalizeListItemText(line))
      .filter(Boolean);
  }

  // Ưu tiên 2: nhiều dòng rời (mỗi dòng 1 ý).
  if (lines.length >= 2) {
    return lines.map((line) => normalizeListItemText(line)).filter(Boolean);
  }

  // Ưu tiên 3: 1 dòng nhưng các minh chứng/ý ngăn cách bằng dấu `;` ngoài ngoặc đơn.
  const singleLine = lines[0] ?? "";
  const semiParts = splitByTopLevelSemicolon(singleLine);
  if (semiParts.length >= 2) {
    return semiParts;
  }

  // Fallback: giữ nguyên thành 1 mục duy nhất để không làm mất nội dung.
  return singleLine ? [singleLine] : [];
}

// Tạo regex tổng hợp tìm vị trí bắt đầu của các đầu mục chuẩn trong chuỗi gợi ý.
function buildHeadingScannerRegex(rules: ReadonlyArray<HeadingRule>): RegExp {
  const combinedLabels = rules
    .map((rule, idx) => `(?<h${idx}>${rule.labelPattern})`)
    .join("|");
  // Cho phép đầu mục đứng ở đầu chuỗi, sau xuống dòng, hoặc sau dấu kết câu `.!?` (kèm ngoặc kép đóng `"`/`”`
  // cho định dạng 1 đoạn dính liền kiểu cũ như `...dự án [tên]." Minh chứng nên đính kèm:`).
  // Hỗ trợ tiền tố `(a) `, `(b) `, `1. `, `**` và cụm giải thích mở ngoặc `(...)` ngay trước dấu `:`.
  return new RegExp(
    `(?:^|\\n|(?<=[.!?]["”]?|[)"”])\\s+)(?:\\([a-d]\\)\\s*|[-•*]\\s*|\\d+[.)]\\s*)?(?:\\*\\*)?(?:${combinedLabels})(?:\\*\\*)?(?:\\s*\\((?<hint>[^()\\n]{2,200})\\))?\\s*:`,
    "gi",
  );
}

// Đại diện một vị trí đầu mục đã tìm thấy trong chuỗi gốc trước khi cắt lát nội dung.
interface HeadingMatch {
  matchStart: number; // Vị trí bắt đầu toàn bộ cụm khớp (kể cả khoảng trắng/dấu xuống dòng dẫn trước).
  contentStart: number; // Vị trí bắt đầu phần nội dung ngay sau dấu `:`.
  rule: HeadingRule; // Quy tắc nhãn đầu mục đã khớp.
  contextHint: string | null; // Ghi chú trong ngoặc đơn (nếu có).
}

/**
 * Tách toàn bộ chuỗi gợi ý Skill Gap thành các khối có cấu trúc để `SkillGapAdviceCard` hiển thị rõ ràng.
 * Hàm luôn bảo toàn dữ liệu: nếu không nhận diện được đầu mục nào, vẫn trả fallback sạch không mất chữ.
 */
export function parseStructuredAdvice(
  rawText: string,
  variant: "cv" | "learning",
): ParsedAdviceResult {
  const cleanedText = cleanLeakedPromptTokens(rawText);
  if (!cleanedText) {
    return { cleanedText: "", sections: [], copyableSamples: [] };
  }

  const rules = variant === "cv" ? CV_HEADING_RULES : LEARNING_HEADING_RULES;
  const scanner = buildHeadingScannerRegex(rules);

  // Tìm tất cả các đầu mục chuẩn xuất hiện trong chuỗi đã làm sạch.
  const headings: HeadingMatch[] = [];
  let match: RegExpExecArray | null = scanner.exec(cleanedText);
  while (match !== null) {
    const groups = match.groups ?? {};
    const ruleIdx = rules.findIndex((_, idx) => Boolean(groups[`h${idx}`]));
    if (ruleIdx !== -1) {
      // Nếu ký tự đầu khớp là `\n` hoặc khoảng trắng sau dấu câu, giữ mốc `matchStart` ngay tại chữ đầu nhãn.
      const leadingTrim = match[0].length - match[0].trimStart().length;
      const rawHint = groups.hint ? groups.hint.trim() : "";
      headings.push({
        matchStart: match.index + leadingTrim,
        contentStart: match.index + match[0].length,
        rule: rules[ruleIdx],
        contextHint: rawHint || null,
      });
    }
    match = scanner.exec(cleanedText);
  }

  const sections: AdviceSection[] = [];
  const copyableSamples: string[] = [];
  let deferredHonesty: string | null = null;

  // Fallback khi LLM trả văn bản tự do không theo bất kỳ đầu mục chuẩn nào.
  if (headings.length === 0) {
    const { body, honesty } = extractTrailingHonesty(cleanedText);
    const paragraphs = body
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    for (const para of paragraphs) {
      const lines = para
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const isBulletBlock = lines.every((l) => LINE_BULLET_PREFIX_REGEX.test(l));
      sections.push({
        kind: isBulletBlock ? "evidence" : "paragraph",
        title: null,
        contextHint: null,
        items: isBulletBlock
          ? lines.map((l) => normalizeListItemText(l)).filter(Boolean)
          : [para],
      });
    }
    if (honesty) {
      sections.push({
        kind: "honesty",
        title: "Lưu ý trung thực",
        contextHint: null,
        items: [honesty],
      });
    }
    return { cleanedText, sections, copyableSamples };
  }

  // Nếu có đoạn mở đầu đứng trước đầu mục đầu tiên, giữ nguyên thành 1 khối `paragraph` gọn.
  const preamble = cleanedText.slice(0, headings[0].matchStart).trim();
  if (preamble) {
    sections.push({
      kind: "paragraph",
      title: null,
      contextHint: null,
      items: [preamble],
    });
  }

  // Cắt lát phần nội dung tương ứng cho từng đầu mục đã phát hiện.
  for (let i = 0; i < headings.length; i += 1) {
    const current = headings[i];
    const nextStart =
      i + 1 < headings.length ? headings[i + 1].matchStart : cleanedText.length;
    const rawSlice = cleanedText
      .slice(current.contentStart, nextStart)
      .replace(/^\s*[-–—]?\s*(?=\n|$)/, "")
      .trim();

    if (!rawSlice) {
      continue;
    }

    if (current.rule.kind === "samples") {
      const { body, honesty } = extractTrailingHonesty(rawSlice);
      if (honesty && !deferredHonesty) {
        deferredHonesty = honesty;
      }
      const { samples, extraContext } = parseSampleItems(body);
      if (samples.length > 0) {
        copyableSamples.push(...samples);
        // Viết hoa nhẹ chữ cái đầu của `contextHint` để hiển thị chỉn chu bên dưới nhãn mục.
        const hintRaw = current.contextHint ?? extraContext;
        const formattedHint = hintRaw
          ? hintRaw.charAt(0).toUpperCase() + hintRaw.slice(1)
          : null;
        sections.push({
          kind: "samples",
          title: current.rule.canonicalTitle,
          contextHint: formattedHint,
          items: samples,
        });
      }
      continue;
    }

    if (
      current.rule.kind === "evidence" ||
      current.rule.kind === "focus" ||
      current.rule.kind === "practice" ||
      current.rule.kind === "done"
    ) {
      const { body, honesty } = extractTrailingHonesty(rawSlice);
      if (honesty && !deferredHonesty) {
        deferredHonesty = honesty;
      }
      const items = parseBulletItems(body);
      if (items.length > 0) {
        sections.push({
          kind: current.rule.kind,
          title: current.rule.canonicalTitle,
          contextHint: current.contextHint,
          items,
        });
      }
      continue;
    }

    if (current.rule.kind === "honesty") {
      sections.push({
        kind: "honesty",
        title: current.rule.canonicalTitle,
        contextHint: null,
        items: [rawSlice.replace(/\s+/g, " ").trim()],
      });
      continue;
    }

    // Các khối đoạn văn (`gap`, `paragraph`): vẫn kiểm tra nếu dính câu nhắc trung thực cuối đoạn.
    const { body, honesty } = extractTrailingHonesty(rawSlice);
    if (honesty && !deferredHonesty) {
      deferredHonesty = honesty;
    }
    if (body) {
      sections.push({
        kind: current.rule.kind,
        title: current.rule.canonicalTitle,
        contextHint: current.contextHint,
        items: [body.replace(/\s+/g, " ").trim()],
      });
    }
  }

  // Nếu có câu lưu ý trung thực tách ra từ cuối mục trước đó và chưa có khối `honesty` tường minh thì nối vào cuối.
  const hasExplicitHonesty = sections.some((sec) => sec.kind === "honesty");
  if (deferredHonesty && !hasExplicitHonesty) {
    sections.push({
      kind: "honesty",
      title: "Lưu ý trung thực",
      contextHint: null,
      items: [deferredHonesty],
    });
  }

  return { cleanedText, sections, copyableSamples };
}

/**
 * Tách một đoạn văn thành các token văn bản thường và chỗ trống `[...]` cần người dùng tự điền số liệu thật.
 * Ví dụ: `"Đạt [số buổi thật] với nhóm."` -> `[text("Đạt "), placeholder("[số buổi thật]"), text(" với nhóm.")]`.
 */
export function tokenizePlaceholders(text: string): AdviceTextToken[] {
  const tokens: AdviceTextToken[] = [];
  const regex = new RegExp(PLACEHOLDER_TOKEN_REGEX.source, "g");
  let lastIndex = 0;
  let match: RegExpExecArray | null = regex.exec(text);

  while (match !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        type: "text",
        value: text.slice(lastIndex, match.index),
      });
    }
    tokens.push({
      type: "placeholder",
      value: match[0],
    });
    lastIndex = match.index + match[0].length;
    match = regex.exec(text);
  }

  if (lastIndex < text.length) {
    tokens.push({
      type: "text",
      value: text.slice(lastIndex),
    });
  }

  return tokens.length > 0 ? tokens : [{ type: "text", value: text }];
}
