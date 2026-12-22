export type GitHubReadmeInlineNode =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "strong" | "emphasis" | "strike"; children: GitHubReadmeInlineNode[] }
  | { type: "link"; href: string; children: GitHubReadmeInlineNode[] };

export type GitHubReadmeBlock =
  | { type: "heading"; level: number; children: GitHubReadmeInlineNode[] }
  | { type: "paragraph"; children: GitHubReadmeInlineNode[] }
  | { type: "list"; ordered: boolean; items: GitHubReadmeInlineNode[][] }
  | { type: "quote"; children: GitHubReadmeInlineNode[] }
  | { type: "code"; language: string | null; value: string };

type ReadmeSegment =
  | { type: "prose"; value: string }
  | { type: "code"; language: string | null; value: string };

interface PreparedProseSegment {
  type: "prose";
  value: string;
  inlineCode: string[];
}

type PreparedReadmeSegment = PreparedProseSegment | Extract<ReadmeSegment, { type: "code" }>;

const INLINE_CODE_START = "\uE000HIREUS_README_CODE_";
const INLINE_CODE_END = "\uE001";
const README_DISPLAY_LIMIT = 12_000;

// Tách code fence trước khi làm sạch HTML để giữ nguyên ví dụ mã dưới dạng code an toàn.
function splitReadmeSegments(value: string): ReadmeSegment[] {
  const lines = value.replace(/\r\n?/g, "\n").split("\n");
  const segments: ReadmeSegment[] = [];
  let proseLines: string[] = [];

  // Ghi lại phần văn bản thường trước mỗi fence để parser xử lý riêng khỏi code.
  const flushProse = () => {
    if (proseLines.length > 0) {
      segments.push({ type: "prose", value: proseLines.join("\n") });
      proseLines = [];
    }
  };

  for (let index = 0; index < lines.length; index += 1) {
    const fence = lines[index].match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (!fence) {
      proseLines.push(lines[index]);
      continue;
    }

    flushProse();
    const marker = fence[1];
    const markerCharacter = marker[0];
    const language = fence[2].trim().split(/\s+/)[0]?.match(/^[a-z0-9_+-]+$/i)?.[0] ?? null;
    const codeLines: string[] = [];
    let closingIndex = index + 1;
    const closingPattern = new RegExp(`^ {0,3}${markerCharacter}{${marker.length},}\\s*$`);

    for (; closingIndex < lines.length; closingIndex += 1) {
      if (closingPattern.test(lines[closingIndex])) {
        break;
      }
      codeLines.push(lines[closingIndex]);
    }

    segments.push({ type: "code", language, value: codeLines.join("\n") });
    index = closingIndex < lines.length ? closingIndex : lines.length;
  }

  flushProse();
  return segments;
}

// Bảo toàn code span inline bằng placeholder trước khi loại bỏ các thẻ HTML trang trí.
function protectInlineCode(value: string): PreparedProseSegment {
  const inlineCode: string[] = [];
  const protectedValue = value.replace(/(`+)([^\n]*?)\1/g, (_match, _fence: string, code: string) => {
    const index = inlineCode.push(code) - 1;
    return `${INLINE_CODE_START}${index}${INLINE_CODE_END}`;
  });

  return {
    type: "prose",
    value: stripReadmeHtml(protectedValue),
    inlineCode,
  };
}

// Bỏ HTML không đáng tin, giữ văn bản nằm trong thẻ nội dung và loại toàn bộ media nhúng.
function stripReadmeHtml(value: string): string {
  return value
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(
      /<(script|style|iframe|object|embed|svg|picture|video|audio|canvas|template|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
      "",
    )
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_match, level: string, content: string) => {
      return `${"#".repeat(Number(level))} ${content}\n`;
    })
    .replace(/<(https?:\/\/[^>\s]+)>/gi, "[$1]($1)")
    .replace(/<br\b[^>]*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|section|article|li|h[1-6]|ul|ol|blockquote|tr|td|th|table|details|summary)\s*>/gi, "\n")
    .replace(/<(?:img|source|track|input|meta|link)\b[^>]*\/?>/gi, "")
    .replace(/<\/?[a-z][a-z0-9:-]*(?:\s[^<>]*?)?\s*\/?>/gi, "");
}

// Tìm dấu đóng có xét ký tự escape để không cắt nhầm nhãn link Markdown.
function findClosingBracket(value: string, startIndex: number): number {
  let depth = 0;
  for (let index = startIndex; index < value.length; index += 1) {
    if (value[index] === "\\") {
      index += 1;
      continue;
    }
    if (value[index] === "[") {
      depth += 1;
    } else if (value[index] === "]") {
      if (depth === 0) {
        return index;
      }
      depth -= 1;
    }
  }
  return -1;
}

// Tìm dấu ngoặc đóng của link và cho phép URL chứa ngoặc đơn cân bằng.
function findClosingParenthesis(value: string, startIndex: number): number {
  let depth = 0;
  for (let index = startIndex + 1; index < value.length; index += 1) {
    if (value[index] === "\\") {
      index += 1;
      continue;
    }
    if (value[index] === "(") {
      depth += 1;
    } else if (value[index] === ")") {
      if (depth === 0) {
        return index;
      }
      depth -= 1;
    }
  }
  return -1;
}

// Đọc link đích nhưng không biến URL tương đối thành link nếu thiếu ngữ cảnh branch/path.
function readMarkdownLinkTarget(
  value: string,
  startIndex: number,
): { destination: string; endIndex: number } | null {
  const firstCharacter = value[startIndex];
  if (firstCharacter === "(") {
    const closingIndex = findClosingParenthesis(value, startIndex);
    if (closingIndex < 0) {
      return null;
    }
    const inside = value.slice(startIndex + 1, closingIndex).trim();
    const destination = inside.startsWith("<")
      ? inside.slice(1, inside.indexOf(">"))
      : inside.split(/\s+/, 1)[0];
    return destination ? { destination, endIndex: closingIndex + 1 } : null;
  }

  if (firstCharacter === "[") {
    const closingIndex = findClosingBracket(value, startIndex + 1);
    if (closingIndex < 0) {
      return null;
    }
    return {
      destination: value.slice(startIndex + 1, closingIndex).trim(),
      endIndex: closingIndex + 1,
    };
  }
  return null;
}

// Chỉ cho phép link HTTPS tuyệt đối, không có thông tin đăng nhập hoặc ký tự điều khiển.
function getSafeHttpsUrl(value: string): string | null {
  if (/[\u0000-\u0020\u007f]/.test(value)) {
    return null;
  }
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

// Chuẩn hóa entity văn bản phổ biến để README dễ đọc mà React vẫn render an toàn dạng text.
function decodeMarkdownEntities(value: string): string {
  const namedEntities: Record<string, string> = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: '"',
  };
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|apos|gt|lt|nbsp|quot);/gi, (entity, name: string) => {
    if (name.toLowerCase().startsWith("#x")) {
      const codePoint = Number.parseInt(name.slice(2), 16);
      return Number.isSafeInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : entity;
    }
    if (name.startsWith("#")) {
      const codePoint = Number.parseInt(name.slice(1), 10);
      return Number.isSafeInteger(codePoint) && codePoint > 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : entity;
    }
    return namedEntities[name.toLowerCase()] ?? entity;
  });
}

// Chuẩn hóa khóa tham chiếu để hỗ trợ cú pháp link Markdown kiểu reference.
function normalizeReferenceKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

// Phân tích inline Markdown thành text node và link HTTPS; mọi nhãn đều được React escape.
function parseInlineMarkdown(
  value: string,
  references: Map<string, string>,
  inlineCode: string[],
  depth = 0,
): GitHubReadmeInlineNode[] {
  if (depth > 6) {
    return [{ type: "text", value: decodeMarkdownEntities(value) }];
  }

  const nodes: GitHubReadmeInlineNode[] = [];
  let textBuffer = "";
  // Gom ký tự thường thành một node để giảm số phần tử React tạo ra.
  const flushText = () => {
    if (textBuffer) {
      nodes.push({ type: "text", value: decodeMarkdownEntities(textBuffer) });
      textBuffer = "";
    }
  };

  for (let index = 0; index < value.length;) {
    if (value.startsWith(INLINE_CODE_START, index)) {
      const endIndex = value.indexOf(INLINE_CODE_END, index + INLINE_CODE_START.length);
      const codeIndex = Number(value.slice(index + INLINE_CODE_START.length, endIndex));
      if (endIndex >= 0 && inlineCode[codeIndex] !== undefined) {
        flushText();
        nodes.push({ type: "code", value: inlineCode[codeIndex] });
        index = endIndex + INLINE_CODE_END.length;
        continue;
      }
    }

    if (value[index] === "\\" && index + 1 < value.length) {
      textBuffer += value[index + 1];
      index += 2;
      continue;
    }

    const isImage = value[index] === "!" && value[index + 1] === "[";
    const bracketStart = isImage ? index + 2 : value[index] === "[" ? index + 1 : -1;
    if (bracketStart >= 0) {
      const closingBracket = findClosingBracket(value, bracketStart);
      if (closingBracket >= 0) {
        const label = value.slice(bracketStart, closingBracket);
        const suffixStart = closingBracket + 1;
        const explicitTarget =
          value[suffixStart] === "(" ? readMarkdownLinkTarget(value, suffixStart) : null;
        const referenceSuffix =
          !explicitTarget && value[suffixStart] === "["
            ? readMarkdownLinkTarget(value, suffixStart)
            : null;
        const referenceKey = normalizeReferenceKey(
          referenceSuffix?.destination || label,
        );
        const referenceTarget = references.get(referenceKey);
        const destination = explicitTarget?.destination ?? referenceTarget;
        const consumedEnd = explicitTarget?.endIndex ?? referenceSuffix?.endIndex ?? closingBracket + 1;

        if (isImage) {
          if (explicitTarget || referenceTarget || referenceSuffix) {
            index = consumedEnd;
            continue;
          }
          textBuffer += label;
          index = closingBracket + 1;
          continue;
        }

        if (destination) {
          flushText();
          const children = parseInlineMarkdown(label, references, inlineCode, depth + 1);
          const href = getSafeHttpsUrl(destination);
          if (href) {
            nodes.push({ type: "link", href, children });
          } else {
            nodes.push(...children);
          }
          index = consumedEnd;
          continue;
        }
      }
    }

    const delimiter = ["**", "__", "~~", "*", "_"]
      .find((candidate) => value.startsWith(candidate, index));
    if (delimiter) {
      const closingIndex = value.indexOf(delimiter, index + delimiter.length);
      if (closingIndex > index + delimiter.length) {
        flushText();
        const children = parseInlineMarkdown(
          value.slice(index + delimiter.length, closingIndex),
          references,
          inlineCode,
          depth + 1,
        );
        const type = delimiter === "~~" ? "strike" : delimiter.length === 2 ? "strong" : "emphasis";
        nodes.push({ type, children });
        index = closingIndex + delimiter.length;
        continue;
      }
    }

    textBuffer += value[index];
    index += 1;
  }

  flushText();
  return nodes;
}

// Phân tích văn bản thành tiêu đề, đoạn, danh sách, trích dẫn và code block dễ quét.
function parseReadmeProse(
  value: string,
  references: Map<string, string>,
  inlineCode: string[],
): GitHubReadmeBlock[] {
  const blocks: GitHubReadmeBlock[] = [];
  const paragraphLines: string[] = [];
  const quoteLines: string[] = [];
  let currentList: Extract<GitHubReadmeBlock, { type: "list" }> | null = null;

  // Kết thúc đoạn văn hiện tại trước khi parser chuyển sang block khác.
  const flushParagraph = () => {
    if (paragraphLines.length > 0) {
      const children = parseInlineMarkdown(paragraphLines.join(" ").trim(), references, inlineCode);
      if (children.length > 0) {
        blocks.push({ type: "paragraph", children });
      }
      paragraphLines.length = 0;
    }
  };
  // Giữ các dòng quote liền nhau trong một block dễ đọc.
  const flushQuote = () => {
    if (quoteLines.length > 0) {
      const children = parseInlineMarkdown(quoteLines.join(" ").trim(), references, inlineCode);
      if (children.length > 0) {
        blocks.push({ type: "quote", children });
      }
      quoteLines.length = 0;
    }
  };
  // Phát danh sách đang gom trước khi bắt đầu kiểu block mới.
  const flushList = () => {
    if (currentList) {
      blocks.push(currentList);
      currentList = null;
    }
  };
  // Đóng mọi block dạng văn bản khi gặp dòng trống hoặc một block độc lập.
  const flushTextBlocks = () => {
    flushParagraph();
    flushQuote();
    flushList();
  };

  for (const line of value.split("\n")) {
    const trimmedLine = line.trim();
    if (!trimmedLine) {
      flushTextBlocks();
      continue;
    }

    const heading = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      flushTextBlocks();
      blocks.push({
        type: "heading",
        level: heading[1].length,
        children: parseInlineMarkdown(heading[2], references, inlineCode),
      });
      continue;
    }

    if (/^ {0,3}(?:(?:-{3,})|(?:\*{3,})|(?:_{3,}))\s*$/.test(line)) {
      flushTextBlocks();
      continue;
    }

    const quote = line.match(/^ {0,3}>\s?(.*)$/);
    if (quote) {
      flushParagraph();
      flushList();
      quoteLines.push(quote[1]);
      continue;
    }
    flushQuote();

    const listItem = line.match(/^ {0,3}(?:(?:[-+*])|(\d+)[.)])\s+(.+)$/);
    if (listItem) {
      flushParagraph();
      const ordered = Boolean(listItem[1]);
      if (currentList && currentList.ordered !== ordered) {
        flushList();
      }
      currentList ??= { type: "list", ordered, items: [] };
      currentList.items.push(parseInlineMarkdown(listItem[2], references, inlineCode));
      continue;
    }
    flushList();
    paragraphLines.push(line);
  }

  flushTextBlocks();
  return blocks;
}

// Chuyển README thành node an toàn; raw HTML bị bỏ và link tương đối không được biến thành đích giả.
export function parseGitHubReadmeMarkdown(value: string): GitHubReadmeBlock[] {
  const segments = splitReadmeSegments(value).map((segment): PreparedReadmeSegment => {
    return segment.type === "code" ? segment : protectInlineCode(segment.value);
  });
  const references = new Map<string, string>();
  const cleanedSegments = segments.map((segment): PreparedReadmeSegment => {
    if (segment.type === "code") {
      return segment;
    }
    const lines: string[] = [];
    for (const line of segment.value.split("\n")) {
      const definition = line.match(/^\s{0,3}\[([^\]]+)\]:\s*(?:<([^>]+)>|(\S+))(?:\s+.*)?\s*$/);
      if (definition) {
        const key = normalizeReferenceKey(definition[1]);
        references.set(key, definition[2] ?? definition[3]);
      } else {
        lines.push(line);
      }
    }
    return { ...segment, value: lines.join("\n") };
  });

  return cleanedSegments.flatMap((segment) => {
    if (segment.type === "code") {
      return [{ type: "code", language: segment.language, value: segment.value } satisfies GitHubReadmeBlock];
    }
    return parseReadmeProse(segment.value, references, segment.inlineCode);
  });
}

// Giới hạn theo code point để không cắt đôi ký tự tiếng Việt hoặc emoji trong README dài.
export function limitGitHubReadmePreview(
  value: string,
  maxCharacters = README_DISPLAY_LIMIT,
): { text: string; truncated: boolean } {
  let endIndex = 0;
  let characterCount = 0;
  const limit = Math.max(0, Math.floor(maxCharacters));
  while (endIndex < value.length && characterCount < limit) {
    const codePoint = value.codePointAt(endIndex) ?? 0;
    endIndex += codePoint > 0xffff ? 2 : 1;
    characterCount += 1;
  }
  return {
    text: value.slice(0, endIndex),
    truncated: endIndex < value.length,
  };
}

// Chỉ tạo link mở repository khi URL metadata vẫn thuộc github.com và trỏ đúng repository root.
export function getSafeGitHubRepositoryPageUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.hostname !== "github.com" ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/[a-z0-9-]+\/[a-z0-9._-]+\/?$/i.test(url.pathname)
    ) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}
