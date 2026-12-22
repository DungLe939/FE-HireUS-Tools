import { describe, expect, it, vi } from "vitest";
import {
  GitHubProjectImportController,
} from "@/features/cv-builder/lib/github-project-import-controller";
import {
  GitHubRepositoryError,
  type GitHubRepositorySource,
} from "@/features/cv-builder/lib/github-repository-adapter";

const source: GitHubRepositorySource = {
  name: "demo",
  fullName: "octocat/demo",
  htmlUrl: "https://github.com/octocat/demo",
  description: null,
  primaryLanguage: null,
  topics: [],
  readme: { status: "missing" },
};

// Tạo Promise có thể resolve theo thứ tự do test lựa chọn.
function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

describe("điều phối import GitHub", () => {
  // Chỉ giữ response URL B khi URL A trả về muộn sau request mới hơn.
  it("bỏ qua response cũ theo thứ tự request", async () => {
    const controller = new GitHubProjectImportController();
    const first = createDeferred<GitHubRepositorySource>();
    const second = createDeferred<GitHubRepositorySource>();
    const lookup = vi
      .fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const firstRequest = controller.lookup("https://github.com/octocat/first", lookup);
    const secondRequest = controller.lookup("https://github.com/octocat/second", lookup);
    second.resolve({ ...source, name: "second", fullName: "octocat/second" });

    await expect(secondRequest).resolves.toMatchObject({
      status: "success",
      repository: { name: "second" },
    });
    first.resolve({ ...source, name: "first", fullName: "octocat/first" });
    await expect(firstRequest).resolves.toEqual({ status: "cancelled" });
  });

  // Đóng dialog hủy request hiện hành và adapter không thể công bố lỗi cũ về sau.
  it("hủy request đang chờ khi dialog đóng", async () => {
    const controller = new GitHubProjectImportController();
    const deferred = createDeferred<GitHubRepositorySource>();
    const lookup = vi.fn(() => deferred.promise);
    const pending = controller.lookup("https://github.com/octocat/demo", lookup);

    controller.cancel();
    deferred.reject(new GitHubRepositoryError("network", "Lỗi mạng"));
    await expect(pending).resolves.toEqual({ status: "cancelled" });
  });
});
