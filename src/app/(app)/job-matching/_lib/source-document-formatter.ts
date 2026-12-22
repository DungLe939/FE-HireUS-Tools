/**
 * Bộ phân tích cấu trúc tài liệu thuần (JD và CV trích xuất) bảo toàn chính xác
 * chỉ số ký tự gốc (`start`, `end`) trên `rawText` để không làm lệch vùng tô sáng `<mark>`
 * và cơ chế cuộn tới đúng trích dẫn khi người dùng đối chiếu.
 */

export interface TextSlice {
  start: number;
  end: number;
}

export interface MetadataEntry {
  labelSlice: TextSlice;
  valueSlice: TextSlice | null;
}

export type SourceDocBlock =
  | { type: "metadata"; entries: MetadataEntry[] }
  | { type: "heading"; level: 2 | 3; slice: TextSlice; isSubtitle?: boolean }
  | { type: "list"; style: "bullet" | "implicit"; items: TextSlice[][] }
  | { type: "paragraph"; slices: TextSlice[] };

interface ScannedLine {
  lineStart: number;
  lineEnd: number;
  trimStart: number;
  trimEnd: number;
  trimmed: string;
  isEmpty: boolean;
}

// Tập ký tự khoảng trắng mở rộng (bao gồm non-breaking space và em/en-space hay gặp khi copy JD từ web).
const SPACE_CHAR_REGEX = /^[\s\u00A0\u2002\u2003\u2009\t]$/;
const WIDE_SPACE_RUN_REGEX = /[\u2002\u2003\u2009\t\u00A0]+/g;
const MARKDOWN_HEADING_REGEX =
  /^(#{1,3})[\s\u00A0\u2002\u2003\u2009\t]+(.+)$/;
const BULLET_LINE_REGEX =
  /^([•●▪▫◦‣⁃·✓✔➢➤→▸►–—\-*+])[\s\u00A0\u2002\u2003\u2009\t]+(.+)$/;
const NUMBERED_HEADING_REGEX = /^\d{1,2}[.)][\s\u00A0\u2002\u2003\u2009\t]+\S/;
const METADATA_LINE_REGEX =
  /^([^:\n]{2,40}?):[\s\u00A0\u2002\u2003\u2009\t]*(.*)$/;

// Các khóa thông tin tóm tắt thường nằm ở đầu JD (tách thành thẻ metadata gọn gàng).
const JD_METADATA_KEYS = new Set([
  "vị trí",
  "chức danh",
  "địa điểm",
  "nơi làm việc",
  "công ty",
  "doanh nghiệp",
  "mức lương",
  "lương",
  "hình thức",
  "hình thức làm việc",
  "loại hình",
  "kinh nghiệm",
  "cấp bậc",
  "số lượng",
  "hạn nộp",
  "ngành nghề",
  "kỹ năng",
  "position",
  "job title",
  "title",
  "role",
  "location",
  "company",
  "salary",
  "compensation",
  "work mode",
  "work type",
  "employment type",
  "experience",
  "job level",
  "level",
  "job expertise",
  "job domain",
  "skills",
  "department",
  "team",
  "posted",
  "deadline",
]);

// Tiêu đề mục lớn chuẩn hóa thường gặp trong JD (tiếng Việt và tiếng Anh).
const KNOWN_JD_H2_HEADINGS = new Set([
  "mô tả công việc",
  "yêu cầu ứng viên",
  "yêu cầu công việc",
  "yêu cầu chuyên môn",
  "yêu cầu kinh nghiệm",
  "kỹ năng và kinh nghiệm",
  "trách nhiệm công việc",
  "nhiệm vụ chính",
  "quyền lợi",
  "quyền lợi ứng viên",
  "phúc lợi",
  "chế độ đãi ngộ",
  "đãi ngộ",
  "ưu tiên",
  "điểm cộng",
  "về chúng tôi",
  "giới thiệu công ty",
  "thông tin chung",
  "thông tin khác",
  "khác",
  "quy trình phỏng vấn",
  "quy trình tuyển dụng",
  "cách thức ứng tuyển",
  "job description",
  "about us",
  "about the company",
  "about the role",
  "about this role",
  "the role",
  "role overview",
  "position overview",
  "overview",
  "summary",
  "responsibilities",
  "key responsibilities",
  "core responsibilities",
  "what you will do",
  "what you'll do",
  "your role",
  "your impact",
  "your skills and experience",
  "skills and experience",
  "requirements",
  "job requirements",
  "key requirements",
  "minimum qualifications",
  "basic qualifications",
  "qualifications",
  "must have",
  "must-have",
  "nice to have",
  "nice-to-have",
  "preferred qualifications",
  "preferred skills",
  "bonus points",
  "plus",
  "why you'll love working here",
  "why join us",
  "what we offer",
  "benefits",
  "perks",
  "compensation & benefits",
  "top 3 reasons to join us",
  "how to apply",
  "interview process",
  "tech stack",
  "our tech stack",
]);

// Tiêu đề mục lớn chuẩn hóa thường gặp trong CV trích xuất.
const KNOWN_CV_H2_HEADINGS = new Set([
  "contact",
  "contact information",
  "thông tin liên hệ",
  "profile",
  "summary",
  "professional summary",
  "career objective",
  "mục tiêu nghề nghiệp",
  "giới thiệu",
  "skills",
  "technical skills",
  "core skills",
  "kỹ năng",
  "kỹ năng chuyên môn",
  "experience",
  "work experience",
  "professional experience",
  "employment history",
  "kinh nghiệm",
  "kinh nghiệm làm việc",
  "projects",
  "key projects",
  "personal projects",
  "dự án",
  "dự án nổi bật",
  "education",
  "học vấn",
  "certifications",
  "certificates",
  "certifications & awards",
  "awards",
  "honors & awards",
  "chứng chỉ",
  "giải thưởng",
  "languages",
  "ngoại ngữ",
  "activities",
  "extracurricular activities",
  "hoạt động",
  "publications",
  "references",
]);

// Các từ nối/giới từ treo ở cuối dòng cho thấy câu chưa kết thúc và cần nối với dòng sau.
const DANGLING_CONNECTORS = new Set([
  "a",
  "an",
  "the",
  "for",
  "of",
  "to",
  "in",
  "on",
  "at",
  "by",
  "with",
  "and",
  "or",
  "as",
  "from",
  "your",
  "our",
  "their",
  "his",
  "her",
  "is",
  "are",
  "was",
  "were",
  "be",
  "that",
  "which",
  "who",
  "và",
  "hoặc",
  "của",
  "với",
  "cho",
  "trong",
  "tại",
  "như",
  "để",
  "từ",
  "về",
  "là",
]);

// Thu gọn các cụm khoảng trắng rộng/tab thành 1 dấu cách thường khi render từng mảnh văn bản đã cắt offset.
export function normalizeDisplayFragment(text: string): string {
  return text.replace(WIDE_SPACE_RUN_REGEX, " ");
}

// Chuẩn hóa khóa/tiêu đề để tra từ điển nhận diện mà không phụ thuộc hoa thường hay dấu hai chấm cuối.
function normalizeKeyText(text: string): string {
  return text
    .trim()
    .replace(/:+$/, "")
    .replace(/[\s\u00A0\u2002\u2003\u2009\t]+/g, " ")
    .toLowerCase();
}

// Kiểm tra ký tự đầu tiên có phải chữ thường Unicode (dấu hiệu câu đang chạy tiếp từ dòng trước).
function startsWithLowercase(text: string): boolean {
  return /^\p{Ll}/u.test(text);
}

// Kiểm tra ký tự đầu tiên có phải chữ hoa Unicode.
function startsWithUppercase(text: string): boolean {
  return /^\p{Lu}/u.test(text);
}

// Lấy từ cuối cùng đã chuẩn hóa chữ thường (bỏ dấu câu kép/ngoặc bao nếu có) để phát hiện từ nối treo.
function getTrailingWord(text: string): string {
  const tokens = text.trim().split(/[\s\u00A0\u2002\u2003\u2009\t]+/);
  if (tokens.length === 0) return "";
  return tokens[tokens.length - 1].toLowerCase().replace(/^["'“‘(]+/, "");
}

// Đếm chênh lệch ngoặc mở chưa đóng trong một dòng hoặc cụm dòng để nối tiếp dòng sau.
function hasUnclosedParen(text: string): boolean {
  let balance = 0;
  for (const ch of text) {
    if (ch === "(") balance += 1;
    else if (ch === ")") balance -= 1;
  }
  return balance > 0;
}

// Quét từng dòng của văn bản gốc và ghi lại offset cắt khoảng trắng hai đầu chính xác 100%.
function scanRawLines(rawText: string): ScannedLine[] {
  const lines: ScannedLine[] = [];
  let pos = 0;

  while (pos <= rawText.length) {
    const nlIdx = rawText.indexOf("\n", pos);
    const rawLineEnd = nlIdx === -1 ? rawText.length : nlIdx;
    const lineEnd =
      rawLineEnd > pos && rawText[rawLineEnd - 1] === "\r"
        ? rawLineEnd - 1
        : rawLineEnd;

    let trimStart = pos;
    while (trimStart < lineEnd && SPACE_CHAR_REGEX.test(rawText[trimStart])) {
      trimStart += 1;
    }

    let trimEnd = lineEnd;
    while (trimEnd > trimStart && SPACE_CHAR_REGEX.test(rawText[trimEnd - 1])) {
      trimEnd -= 1;
    }

    lines.push({
      lineStart: pos,
      lineEnd,
      trimStart,
      trimEnd,
      trimmed: rawText.slice(trimStart, trimEnd),
      isEmpty: trimStart === trimEnd,
    });

    if (nlIdx === -1) break;
    pos = nlIdx + 1;
  }

  return lines;
}

// Tìm dòng không rỗng kế tiếp để ngữ cảnh nhìn trước giúp tránh phân loại nhầm tiêu đề con.
function findNextNonEmptyLine(
  lines: readonly ScannedLine[],
  fromIndex: number,
): ScannedLine | null {
  for (let i = fromIndex + 1; i < lines.length; i += 1) {
    if (!lines[i].isEmpty) return lines[i];
  }
  return null;
}

// Thử phân tích một dòng đầu JD thành cặp metadata `Khóa: Giá trị` (bỏ qua nếu khóa thực chất là tiêu đề mục lớn).
function matchJdMetadataLine(
  rawText: string,
  line: ScannedLine,
): MetadataEntry | null {
  const match = METADATA_LINE_REGEX.exec(line.trimmed);
  if (!match) return null;

  const rawKey = match[1];
  const normKey = normalizeKeyText(rawKey);
  if (!normKey || KNOWN_JD_H2_HEADINGS.has(normKey)) {
    return null;
  }
  if (!JD_METADATA_KEYS.has(normKey)) {
    return null;
  }

  const colonIdx = rawText.indexOf(":", line.trimStart);
  if (colonIdx === -1 || colonIdx >= line.trimEnd) {
    return null;
  }

  // Cắt khoảng trắng trước dấu hai chấm cho phần nhãn, và sau dấu hai chấm cho phần giá trị.
  let labelEnd = colonIdx;
  while (
    labelEnd > line.trimStart &&
    SPACE_CHAR_REGEX.test(rawText[labelEnd - 1])
  ) {
    labelEnd -= 1;
  }

  let valueStart = colonIdx + 1;
  while (
    valueStart < line.trimEnd &&
    SPACE_CHAR_REGEX.test(rawText[valueStart])
  ) {
    valueStart += 1;
  }

  return {
    labelSlice: { start: line.trimStart, end: labelEnd },
    valueSlice:
      valueStart < line.trimEnd
        ? { start: valueStart, end: line.trimEnd }
        : null,
  };
}

// Kiểm tra một dòng có khớp mẫu tiêu đề mục lớn (H2/đánh số/in hoa CV) hay không.
function matchMajorHeading(
  rawText: string,
  line: ScannedLine,
  nextLine: ScannedLine | null,
  docType: "jd" | "cv",
  hasSeenH2: boolean,
): { level: 2 | 3; slice: TextSlice } | null {
  const norm = normalizeKeyText(line.trimmed);
  if (!norm) return null;

  // Rút dấu hai chấm cuối tiêu đề (vd "Mô tả công việc:" -> "Mô tả công việc") để chữ hiển thị gọn hơn.
  const endWithoutColon = line.trimmed.endsWith(":")
    ? line.trimEnd - 1
    : line.trimEnd;
  const cleanSlice: TextSlice = {
    start: line.trimStart,
    end: endWithoutColon > line.trimStart ? endWithoutColon : line.trimEnd,
  };

  if (docType === "jd" && KNOWN_JD_H2_HEADINGS.has(norm)) {
    return { level: 2, slice: cleanSlice };
  }
  if (docType === "cv" && KNOWN_CV_H2_HEADINGS.has(norm)) {
    return { level: 2, slice: cleanSlice };
  }

  // Tiêu đề đánh số dạng "1. Nghiên cứu và phát triển giải pháp AI" (không kết thúc bằng dấu chấm câu).
  if (
    NUMBERED_HEADING_REGEX.test(line.trimmed) &&
    line.trimmed.length <= 90 &&
    !/[.!?]$/.test(line.trimmed) &&
    !(nextLine && startsWithLowercase(nextLine.trimmed))
  ) {
    return { level: hasSeenH2 ? 3 : 2, slice: cleanSlice };
  }

  // Dòng IN HOA ngắn trong CV trích xuất (vd "TECHNICAL SKILLS", "WORK EXPERIENCE").
  if (
    docType === "cv" &&
    line.trimmed.length >= 4 &&
    line.trimmed.length <= 45 &&
    /\p{Lu}/u.test(line.trimmed) &&
    !/\p{Ll}/u.test(line.trimmed) &&
    !line.trimmed.includes("@") &&
    !/https?:\/\//i.test(line.trimmed) &&
    !/\.$/.test(line.trimmed) &&
    !(nextLine && startsWithLowercase(nextLine.trimmed))
  ) {
    // Kiểm tra lại với slice đầy đủ nếu không kết thúc bằng ':'
    return {
      level: 2,
      slice: cleanSlice,
    };
  }

  return null;
}

// Kiểm tra một dòng có phải nhãn tiêu đề con (H3) theo ngữ cảnh đứng ngay phía trên bullet hoặc đoạn mới.
function isContextualSubheading(
  line: ScannedLine,
  prevLine: ScannedLine | null,
  nextNonEmptyLine: ScannedLine | null,
  hadBlankBefore: boolean,
  docType: "jd" | "cv",
  inSkillsSection: boolean,
): TextSlice | null {
  const text = line.trimmed;
  if (text.length < 2 || text.length > 72) return null;
  if (!startsWithUppercase(text)) return null;

  const words = text.split(/[\s\u00A0\u2002\u2003\u2009\t]+/).filter(Boolean);
  if (words.length === 0 || words.length > 10) return null;

  // Loại bỏ câu hoàn chỉnh, đoạn liệt kê có dấu chấm/phẩy cuối, email, link, ngày tháng hoặc từ nối treo.
  if (/[.!?;,]$/.test(text)) return null;
  if (DANGLING_CONNECTORS.has(getTrailingWord(text))) return null;
  if (
    text.includes("@") ||
    /https?:\/\/|github\.com|linkedin\.com/i.test(text) ||
    /\b\d{1,2}\/\d{4}\b/.test(text) ||
    /^(?:\+?\d[\d\s\-()]{6,})$/.test(text)
  ) {
    return null;
  }

  // Bảo vệ chắc chắn khi dòng trước đó (liền kề không có dòng trống) kết thúc lửng giữa câu (vd "We are looking for a").
  if (!hadBlankBefore && prevLine && !prevLine.isEmpty) {
    const prevText = prevLine.trimmed;
    if (
      !/[.!?:;。]$/.test(prevText) &&
      (DANGLING_CONNECTORS.has(getTrailingWord(prevText)) ||
        hasUnclosedParen(prevText))
    ) {
      return null;
    }
  }

  // Nếu dòng không rỗng kế tiếp bắt đầu bằng chữ thường -> dòng hiện tại đang nằm giữa một câu, không thể là H3.
  if (nextNonEmptyLine && startsWithLowercase(nextNonEmptyLine.trimmed)) {
    return null;
  }

  // Không coi là H3 nếu ngay sau là dòng metadata.
  if (nextNonEmptyLine && METADATA_LINE_REGEX.test(nextNonEmptyLine.trimmed)) {
    const nextMatch = METADATA_LINE_REGEX.exec(nextNonEmptyLine.trimmed);
    if (nextMatch && JD_METADATA_KEYS.has(normalizeKeyText(nextMatch[1]))) {
      return null;
    }
  }

  const endWithoutColon = text.endsWith(":") ? line.trimEnd - 1 : line.trimEnd;
  const headingSlice: TextSlice = {
    start: line.trimStart,
    end: endWithoutColon > line.trimStart ? endWithoutColon : line.trimEnd,
  };

  // Tín hiệu (a): kết thúc bằng dấu `:` mà không có giá trị theo sau trên cùng dòng.
  if (text.endsWith(":") && nextNonEmptyLine) {
    return headingSlice;
  }

  // Tín hiệu (b): dòng không rỗng kế tiếp là bullet tường minh (vd "Delivery" ngay trước "• Develop...").
  if (nextNonEmptyLine && BULLET_LINE_REGEX.test(nextNonEmptyLine.trimmed)) {
    return headingSlice;
  }

  // Tín hiệu (c): đứng sau khoảng trống hoặc tiêu đề khác và theo sau là đoạn mô tả dài / kết thúc bằng dấu chấm.
  if (
    hadBlankBefore &&
    nextNonEmptyLine &&
    !MARKDOWN_HEADING_REGEX.test(nextNonEmptyLine.trimmed) &&
    (nextNonEmptyLine.trimmed.length >= 90 ||
      /\.$/.test(nextNonEmptyLine.trimmed))
  ) {
    return headingSlice;
  }

  // Tín hiệu (d): nhãn nhóm kỹ năng ngắn (1–4 từ, không dấu phẩy) trong mục Skills của CV đứng trước dòng danh sách có dấu phẩy.
  if (
    docType === "cv" &&
    inSkillsSection &&
    words.length <= 4 &&
    !text.includes(",") &&
    nextNonEmptyLine &&
    nextNonEmptyLine.trimmed.includes(",")
  ) {
    return headingSlice;
  }

  return null;
}

// Kiểm tra 2 dòng liền kề (không có dòng trống xen giữa) có phải cùng một câu/đoạn bị ngắt dòng mềm hay không.
function shouldJoinSoftWrappedLine(
  prevText: string,
  nextText: string,
  docType: "jd" | "cv",
): boolean {
  if (!prevText || !nextText) return false;

  if (startsWithLowercase(nextText)) return true;
  if (/[,(\/\-–]$/.test(prevText)) return true;
  if (hasUnclosedParen(prevText)) return true;
  if (DANGLING_CONNECTORS.has(getTrailingWord(prevText))) return true;

  // PDF CV thường ngắt dòng ở cột cố định (~52+ ký tự) dù chưa kết thúc câu.
  if (
    docType === "cv" &&
    !/[.!?:;]$/.test(prevText) &&
    prevText.length >= 52
  ) {
    return true;
  }

  return false;
}

// Kiểm tra một khối paragraph ngắn có đủ điều kiện gom vào danh sách ngầm (như 14 dòng yêu cầu dưới "Your skills and experience").
function isImplicitListCandidate(
  rawText: string,
  block: SourceDocBlock,
): block is { type: "paragraph"; slices: TextSlice[] } {
  if (block.type !== "paragraph") return false;
  if (block.slices.length === 0 || block.slices.length > 2) return false;

  const joined = block.slices
    .map((sl) => rawText.slice(sl.start, sl.end))
    .join(" ");
  if (joined.length < 15 || joined.length > 220) return false;
  if (!/^[\p{Lu}\p{N}]/u.test(joined)) return false;

  // Tránh biến các đoạn văn xuôi có nhiều câu dài thành gạch đầu dòng.
  const sentenceCount = (joined.match(/[.!?](?:\s|$)/g) ?? []).length;
  if (sentenceCount > 2) return false;

  return true;
}

/**
 * Chuyển đổi văn bản thuần `rawText` (JD hoặc CV trích xuất) thành mảng block có cấu trúc,
 * bảo toàn nguyên vẹn mọi khoảng chỉ số ký tự gốc `[start, end]`.
 */
export function parseSourceDocumentBlocks(
  rawText: string,
  docType: "jd" | "cv",
): SourceDocBlock[] {
  if (!rawText || !rawText.trim()) {
    return [];
  }

  const lines = scanRawLines(rawText);
  const blocks: SourceDocBlock[] = [];

  let inMetaRegion = docType === "jd";
  let hasSeenH2 = false;
  let inSkillsSection = false;
  let sawBlankSinceLastContent = true;
  let prevNonEmptyLine: ScannedLine | null = null;
  let lastWasBulletLine = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.isEmpty) {
      sawBlankSinceLastContent = true;
      lastWasBulletLine = false;
      continue;
    }

    const nextNonEmpty = findNextNonEmptyLine(lines, i);
    const lastBlock = blocks[blocks.length - 1];

    // 1. Vùng thông tin tóm tắt đầu JD (gom liên tiếp thành 1 thẻ metadata, kể cả khi có dòng trống ở giữa).
    if (inMetaRegion) {
      const metaEntry = matchJdMetadataLine(rawText, line);
      if (metaEntry) {
        if (lastBlock && lastBlock.type === "metadata") {
          lastBlock.entries.push(metaEntry);
        } else {
          blocks.push({ type: "metadata", entries: [metaEntry] });
        }
        sawBlankSinceLastContent = false;
        prevNonEmptyLine = line;
        lastWasBulletLine = false;
        continue;
      }
    }

    // 2. Tiêu đề Markdown (`#`, `##`, `###`).
    const mdMatch = MARKDOWN_HEADING_REGEX.exec(line.trimmed);
    if (mdMatch) {
      inMetaRegion = false;
      const prefixLen = mdMatch[1].length;
      let contentStart = line.trimStart + prefixLen;
      while (
        contentStart < line.trimEnd &&
        SPACE_CHAR_REGEX.test(rawText[contentStart])
      ) {
        contentStart += 1;
      }
      const rawLevel: 2 | 3 = prefixLen <= 2 ? 2 : 3;
      const isFollowupSubtitle =
        lastBlock?.type === "heading" && lastBlock.level === 2 && rawLevel === 3;
      if (rawLevel === 2) hasSeenH2 = true;
      inSkillsSection = normalizeKeyText(
        rawText.slice(contentStart, line.trimEnd),
      ).includes("skill");
      blocks.push({
        type: "heading",
        level: rawLevel,
        slice: { start: contentStart, end: line.trimEnd },
        isSubtitle: isFollowupSubtitle || undefined,
      });
      sawBlankSinceLastContent = false;
      prevNonEmptyLine = line;
      lastWasBulletLine = false;
      continue;
    }

    // 3. Gạch đầu dòng tường minh (cắt bỏ ký tự bullet và khoảng trắng/em-space `•  ` ở đầu).
    const bulletMatch = BULLET_LINE_REGEX.exec(line.trimmed);
    if (bulletMatch) {
      inMetaRegion = false;
      let contentStart = line.trimStart + bulletMatch[1].length;
      while (
        contentStart < line.trimEnd &&
        SPACE_CHAR_REGEX.test(rawText[contentStart])
      ) {
        contentStart += 1;
      }
      const itemSlice: TextSlice = { start: contentStart, end: line.trimEnd };
      if (lastBlock && lastBlock.type === "list" && lastBlock.style === "bullet") {
        lastBlock.items.push([itemSlice]);
      } else {
        blocks.push({ type: "list", style: "bullet", items: [[itemSlice]] });
      }
      sawBlankSinceLastContent = false;
      prevNonEmptyLine = line;
      lastWasBulletLine = true;
      continue;
    }

    // 4. Tiêu đề mục lớn đã biết / tiêu đề đánh số / tiêu đề IN HOA ở CV.
    const majorHeading = matchMajorHeading(
      rawText,
      line,
      nextNonEmpty,
      docType,
      hasSeenH2,
    );
    if (majorHeading) {
      inMetaRegion = false;
      if (majorHeading.level === 2) {
        hasSeenH2 = true;
      }
      const normHeading = normalizeKeyText(
        rawText.slice(majorHeading.slice.start, majorHeading.slice.end),
      );
      inSkillsSection =
        normHeading.includes("skill") || normHeading.includes("kỹ năng");

      // Nếu đứng ngay sau một H2 khác (vd "Mô tả công việc:" -> "Job description"), hạ làm subtitle H3 gọn gàng.
      const isBilingualSubtitle =
        lastBlock?.type === "heading" && lastBlock.level === 2;
      blocks.push({
        type: "heading",
        level: isBilingualSubtitle ? 3 : majorHeading.level,
        slice: majorHeading.slice,
        isSubtitle: isBilingualSubtitle || undefined,
      });
      sawBlankSinceLastContent = false;
      prevNonEmptyLine = line;
      lastWasBulletLine = false;
      continue;
    }

    // 5. Nếu ngay trước đó là bullet đang dở câu và dòng hiện tại tiếp nối bằng chữ thường -> nối tiếp vào bullet đó.
    if (
      !sawBlankSinceLastContent &&
      lastWasBulletLine &&
      lastBlock?.type === "list" &&
      lastBlock.style === "bullet" &&
      prevNonEmptyLine &&
      startsWithLowercase(line.trimmed) &&
      !/[.!?:;。]$/.test(prevNonEmptyLine.trimmed)
    ) {
      const currentItems = lastBlock.items;
      currentItems[currentItems.length - 1].push({
        start: line.trimStart,
        end: line.trimEnd,
      });
      sawBlankSinceLastContent = false;
      prevNonEmptyLine = line;
      lastWasBulletLine = true;
      continue;
    }

    // 6. Tiêu đề con theo ngữ cảnh (vd "Delivery", "Design and technical leadership", "Core Web").
    const subheadingSlice = isContextualSubheading(
      line,
      prevNonEmptyLine,
      nextNonEmpty,
      sawBlankSinceLastContent || lastBlock?.type === "heading",
      docType,
      inSkillsSection,
    );
    if (subheadingSlice) {
      inMetaRegion = false;
      blocks.push({
        type: "heading",
        level: 3,
        slice: subheadingSlice,
      });
      sawBlankSinceLastContent = false;
      prevNonEmptyLine = line;
      lastWasBulletLine = false;
      continue;
    }

    // 7. Đoạn văn thường hoặc dòng tiếp nối mềm từ dòng trước cùng đoạn.
    inMetaRegion = false;
    const textSlice: TextSlice = { start: line.trimStart, end: line.trimEnd };

    if (
      !sawBlankSinceLastContent &&
      lastBlock?.type === "paragraph" &&
      prevNonEmptyLine &&
      shouldJoinSoftWrappedLine(prevNonEmptyLine.trimmed, line.trimmed, docType)
    ) {
      lastBlock.slices.push(textSlice);
    } else {
      blocks.push({ type: "paragraph", slices: [textSlice] });
    }

    sawBlankSinceLastContent = false;
    prevNonEmptyLine = line;
    lastWasBulletLine = false;
  }

  if (docType === "cv") {
    return blocks;
  }

  // Hậu xử lý riêng cho JD: gom >= 3 đoạn ngắn liên tiếp thành danh sách ngầm (như mục "Your skills and experience").
  const finalBlocks: SourceDocBlock[] = [];
  let run: Array<{ type: "paragraph"; slices: TextSlice[] }> = [];

  const flushRun = () => {
    if (run.length >= 3) {
      finalBlocks.push({
        type: "list",
        style: "implicit",
        items: run.map((p) => p.slices),
      });
    } else {
      for (const p of run) {
        finalBlocks.push(p);
      }
    }
    run = [];
  };

  for (const block of blocks) {
    if (isImplicitListCandidate(rawText, block)) {
      run.push(block);
    } else {
      flushRun();
      finalBlocks.push(block);
    }
  }
  flushRun();

  return finalBlocks;
}
