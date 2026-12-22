import { describe, expect, it } from "vitest";
import { createCvAchievementSnapshot } from "@/features/cv-builder/lib/cv-achievement-snapshot";
import { createDevelopmentAchievementRepository } from "@/features/cv-builder/lib/achievement-development-storage";
import type { AchievementRecord } from "@/features/cv-builder/types/achievement";

describe("CV achievement snapshot", () => {
  // Mỗi lần chọn tạo một ID mới và chỉ sao chép giá trị, không giữ object thư viện.
  it("tạo snapshot độc lập cho từng CV", () => {
    const libraryItem: AchievementRecord = {
      id: "library-1",
      title: "Tối ưu hiệu năng",
      description: "Cải thiện tốc độ tải.",
    };
    const firstCvCopy = createCvAchievementSnapshot(libraryItem);
    const secondCvCopy = createCvAchievementSnapshot(libraryItem);

    expect(firstCvCopy.id).not.toBe(libraryItem.id);
    expect(secondCvCopy.id).not.toBe(firstCvCopy.id);
    expect(firstCvCopy).not.toBe(libraryItem);
    expect(firstCvCopy.title).toBe(libraryItem.title);
    expect(firstCvCopy.description).toBe(libraryItem.description);

    firstCvCopy.title = "Tên đã sửa trong CV thứ nhất";
    libraryItem.description = "Mô tả thư viện mới.";
    expect(libraryItem.title).toBe("Tối ưu hiệu năng");
    expect(firstCvCopy.title).toBe("Tên đã sửa trong CV thứ nhất");
    expect(firstCvCopy.description).toBe("Cải thiện tốc độ tải.");
    expect(secondCvCopy.title).toBe("Tối ưu hiệu năng");
    expect(secondCvCopy.description).toBe("Cải thiện tốc độ tải.");
  });

  // Chỉnh sửa hoặc xóa library record không thay các snapshot đã được lưu trong những CV khác nhau.
  it("giữ snapshot trong CV sau khi thành tựu gốc được sửa và xóa khỏi thư viện", async () => {
    const storage = new Map<string, string>();
    const repository = createDevelopmentAchievementRepository({
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, String(value)),
      removeItem: (key: string) => storage.delete(key),
    } as unknown as Storage);
    const libraryItem = await repository.create({
      title: "Hoàn thành sản phẩm nhóm",
      description: "Phối hợp phát triển phiên bản đầu tiên.",
    });
    const firstCvCopy = createCvAchievementSnapshot(libraryItem);
    const secondCvCopy = createCvAchievementSnapshot(libraryItem);

    await repository.update(libraryItem.id, {
      title: "Tên thư viện đã đổi",
      description: "Mô tả thư viện phiên bản mới.",
    });
    await repository.delete(libraryItem.id);

    expect(await repository.list()).toEqual([]);
    expect(firstCvCopy.title).toBe("Hoàn thành sản phẩm nhóm");
    expect(secondCvCopy.title).toBe("Hoàn thành sản phẩm nhóm");
    expect(firstCvCopy.description).toBe("Phối hợp phát triển phiên bản đầu tiên.");
    expect(secondCvCopy.description).toBe("Phối hợp phát triển phiên bản đầu tiên.");
  });
});
