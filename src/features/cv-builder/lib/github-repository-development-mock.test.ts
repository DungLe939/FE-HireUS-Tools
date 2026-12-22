import { describe, expect, it, vi } from "vitest";
import {
  createGitHubRepositoryDevelopmentMock,
  type GitHubRepositoryMockScenario,
} from "@/features/cv-builder/lib/github-repository-development-mock";

const repositoryUrl = "https://github.com/demo-owner/demo-project";

describe("fixture GitHub Development opt-in", () => {
  // Fixture thành công chỉ trả metadata tổng hợp và README dạng văn bản, không gọi fetch.
  it("mô phỏng repository có README mà không tạo request mạng", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const repository = await createGitHubRepositoryDevelopmentMock("success", 0)(repositoryUrl);

      expect(repository).toMatchObject({
        name: "demo-project",
        fullName: "demo-owner/demo-project",
        readme: { status: "available" },
      });
      expect(repository.readme.status === "available" ? repository.readme.content : "").toContain(
        "Không xác nhận đóng góp cá nhân",
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // Các tình huống lỗi có mã giống adapter thật để kiểm thử trạng thái giao diện thủ công.
  it.each([
    ["not-found", "not-found"],
    ["rate-limit", "rate-limit"],
    ["timeout", "timeout"],
    ["network-error", "network"],
    ["invalid-response", "invalid-response"],
  ] as const)("mô phỏng tình huống %s", async (scenario, errorCode) => {
    const adapter = createGitHubRepositoryDevelopmentMock(
      scenario as GitHubRepositoryMockScenario,
      0,
    );
    await expect(adapter(repositoryUrl)).rejects.toMatchObject({ code: errorCode });
  });

  // README và mô tả thiếu vẫn là các trường hợp thành công cho phép người dùng tự điền.
  it("mô phỏng repository thiếu README hoặc description", async () => {
    const missingReadme = await createGitHubRepositoryDevelopmentMock("missing-readme", 0)(repositoryUrl);
    const missingDescription = await createGitHubRepositoryDevelopmentMock("missing-description", 0)(repositoryUrl);

    expect(missingReadme.readme).toEqual({ status: "missing" });
    expect(missingDescription.description).toBeNull();
  });
});
