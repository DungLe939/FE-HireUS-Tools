// Tạo ID riêng cho từng mục để React giữ đúng định danh khi danh sách thay đổi.
export function createCvItemId(section: string): string {
  return section + "-" + globalThis.crypto.randomUUID();
}

// Thêm mục bằng mảng mới để không sửa trực tiếp dữ liệu đang nằm trong state.
export function appendCvItem<T>(items: readonly T[], item: T): T[] {
  return [...items, item];
}

// Cập nhật đúng một mục, giữ nguyên ID và tham chiếu của các mục còn lại.
export function updateCvItem<T extends { id: string }>(
  items: readonly T[],
  itemId: string,
  updates: Partial<Omit<T, "id">>,
): T[] {
  return items.map((item) =>
    item.id === itemId ? { ...item, ...updates, id: item.id } : item,
  );
}

// Xóa mục bằng filter để giữ nguyên mảng nguồn và những mục không bị xóa.
export function removeCvItem<T extends { id: string }>(
  items: readonly T[],
  itemId: string,
): T[] {
  return items.filter((item) => item.id !== itemId);
}
