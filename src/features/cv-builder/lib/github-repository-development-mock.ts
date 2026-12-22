import {
  GitHubRepositoryError,
  parseGitHubRepositoryUrl,
  type GitHubRepositoryLookup,
  type GitHubRepositorySource,
} from "@/features/cv-builder/lib/github-repository-adapter";

export type GitHubRepositoryMockScenario =
  | "success"
  | "missing-readme"
  | "missing-description"
  | "not-found"
  | "rate-limit"
  | "timeout"
  | "network-error"
  | "invalid-response";

// Chỉ trả fixture tổng hợp và không gọi fetch để kiểm thử giao diện khi bật thủ công.
export function createGitHubRepositoryDevelopmentMock(
  scenario: GitHubRepositoryMockScenario,
  delayMs = 180,
): GitHubRepositoryLookup {
  return async (value, signal): Promise<GitHubRepositorySource> => {
    if (!parseGitHubRepositoryUrl(value)) {
      throw new GitHubRepositoryError("invalid-url", "Hãy nhập URL HTTPS dạng github.com/owner/repository.");
    }
    if (signal?.aborted) {
      throw new GitHubRepositoryError("cancelled", "Yêu cầu đã được hủy.");
    }

    if (delayMs > 0) {
      await new Promise<void>((resolve, reject) => {
        const timer: { id?: ReturnType<typeof globalThis.setTimeout> } = {};
        const handleAbort = () => {
          if (timer.id) {
            globalThis.clearTimeout(timer.id);
          }
          signal?.removeEventListener("abort", handleAbort);
          reject(new GitHubRepositoryError("cancelled", "Yêu cầu đã được hủy."));
        };
        const finish = () => {
          signal?.removeEventListener("abort", handleAbort);
          resolve();
        };
        timer.id = globalThis.setTimeout(finish, delayMs);
        if (signal?.aborted) {
          handleAbort();
          return;
        }
        signal?.addEventListener("abort", handleAbort, { once: true });
      });
    }

    if (signal?.aborted) {
      throw new GitHubRepositoryError("cancelled", "Yêu cầu đã được hủy.");
    }
    if (scenario === "not-found") {
      throw new GitHubRepositoryError("not-found", "Không tìm thấy repository công khai này.");
    }
    if (scenario === "rate-limit") {
      throw new GitHubRepositoryError("rate-limit", "GitHub đang giới hạn số yêu cầu.", {
        rateLimitRemaining: 0,
        retryAfterSeconds: 60,
      });
    }
    if (scenario === "timeout") {
      throw new GitHubRepositoryError("timeout", "GitHub phản hồi quá lâu. Hãy thử lại sau.");
    }
    if (scenario === "network-error") {
      throw new GitHubRepositoryError("network", "Không thể kết nối tới GitHub.");
    }
    if (scenario === "invalid-response") {
      throw new GitHubRepositoryError("invalid-response", "GitHub trả về dữ liệu không đúng định dạng.");
    }

    const path = parseGitHubRepositoryUrl(value)!;
    return {
      name: path.repository,
      fullName: `${path.owner}/${path.repository}`,
      htmlUrl: path.canonicalUrl,
      description: scenario === "missing-description" ? null : "Fixture mô phỏng cho kiểm thử giao diện.",
      primaryLanguage: "TypeScript",
      topics: ["frontend", "demo"],
      readme:
        scenario === "missing-readme"
          ? { status: "missing" }
          : {
              status: "available",
              content:
                "# Fixture README (Development)\n\nNội dung tổng hợp để kiểm tra cách đọc UTF-8.\n\n- Thông tin này mô tả repository mẫu.\n- Không xác nhận đóng góp cá nhân.\n",
            },
    };
  };
}
