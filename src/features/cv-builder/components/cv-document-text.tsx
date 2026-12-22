import styles from "@/features/cv-builder/styles/cv-templates.module.css";

// Phân biệt đoạn văn và danh sách để đổi cách trình bày mà không đổi chuỗi đã lưu.
type DocumentTextBlock =
  | { type: "paragraph"; content: string; key: number }
  | { type: "bullets"; items: string[]; key: number };

// Chuyển các dòng có dấu đầu dòng sang danh sách HTML mà không sửa giá trị đã lưu trong CV.
function createDocumentTextBlocks(value: string): DocumentTextBlock[] {
  const blocks: DocumentTextBlock[] = [];
  let paragraphLines: string[] = [];
  let bulletItems: string[] = [];

  // Kết thúc đoạn văn tại ranh giới danh sách hoặc dòng trống, giữ các newline còn lại.
  function flushParagraph() {
    if (paragraphLines.length > 0) {
      blocks.push({
        type: "paragraph",
        content: paragraphLines.join("\n"),
        key: blocks.length,
      });
      paragraphLines = [];
    }
  }

  // Gom các dòng bullet liền nhau thành một danh sách HTML thay vì lặp ký tự bullet.
  function flushBullets() {
    if (bulletItems.length > 0) {
      blocks.push({ type: "bullets", items: bulletItems, key: blocks.length });
      bulletItems = [];
    }
  }

  for (const line of value.replace(/\r\n?/g, "\n").split("\n")) {
    const bullet = line.match(/^\s*[•*-]\s+(.+?)\s*$/);

    if (bullet) {
      flushParagraph();
      bulletItems.push(bullet[1]);
      continue;
    }

    if (line.trim() === "") {
      flushParagraph();
      flushBullets();
      continue;
    }

    flushBullets();
    paragraphLines.push(line);
  }

  flushParagraph();
  flushBullets();
  return blocks;
}

// Hiển thị đoạn văn và bullet nhiều dòng theo cùng cấu trúc trong cả ba mẫu CV.
export function CvDocumentText({ text }: { text: string }) {
  if (!text.trim()) {
    return null;
  }

  return (
    <div className={styles.documentText}>
      {createDocumentTextBlocks(text).map((block) =>
        block.type === "paragraph" ? (
          <p className={styles.documentParagraph} key={block.key}>
            {block.content}
          </p>
        ) : (
          <ul className={styles.documentBulletList} key={block.key}>
            {block.items.map((item, index) => (
              <li key={`${block.key}-${index}`}>{item}</li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}
