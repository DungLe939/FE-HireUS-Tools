// Giữ nguyên từng ký tự khi chia text dài thành các đoạn inline cho Paged.js phân trang.
export function splitPrintText(content: string, maxLength = 240): string[] {
  const chunks: string[] = [];
  let current = "";

  // Tách cả từ quá dài nhưng duyệt theo code point để không cắt đôi ký tự Unicode.
  for (const character of content) {
    if (current.length + character.length > maxLength) {
      chunks.push(current);
      current = "";
    }
    current += character;
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}
