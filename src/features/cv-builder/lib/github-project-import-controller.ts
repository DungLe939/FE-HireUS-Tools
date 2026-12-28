import {
  GitHubRepositoryError,
  lookupGitHubRepository,
  type GitHubRepositoryLookup,
  type GitHubRepositorySource,
} from "@/features/cv-builder/lib/github-repository-adapter";

export type GitHubProjectImportLookupResult =
  | { status: "success"; repository: GitHubRepositorySource }
  | { status: "error"; error: GitHubRepositoryError }
  | { status: "cancelled" };

// Điều phối request mới nhất và vô hiệu hóa Promise cũ kể cả khi adapter không hỗ trợ abort.
export class GitHubProjectImportController {
  private sequence = 0;
  private activeRequest: AbortController | null = null;

  // Bắt đầu lần tra cứu mới và chỉ trả kết quả nếu request vẫn là phiên bản hiện hành.
  async lookup(
    value: string,
    adapter: GitHubRepositoryLookup = lookupGitHubRepository,
  ): Promise<GitHubProjectImportLookupResult> {
    this.cancel();
    const sequence = ++this.sequence;
    const requestController = new AbortController();
    this.activeRequest = requestController;

    try {
      const repository = await adapter(value, requestController.signal);
      if (sequence !== this.sequence || requestController.signal.aborted) {
        return { status: "cancelled" };
      }
      return { status: "success", repository };
    } catch (error) {
      if (sequence !== this.sequence || requestController.signal.aborted) {
        return { status: "cancelled" };
      }
      return {
        status: "error",
        error:
          error instanceof GitHubRepositoryError
            ? error
            : new GitHubRepositoryError("network", "Không thể kết nối tới GitHub."),
      };
    } finally {
      if (sequence === this.sequence) {
        this.activeRequest = null;
      }
    }
  }

  // Tăng phiên bản trước khi abort để response chậm không thể cập nhật giao diện sau khi đóng.
  cancel(): void {
    this.sequence += 1;
    this.activeRequest?.abort();
    this.activeRequest = null;
  }
}
