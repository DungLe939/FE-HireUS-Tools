import { describe, expect, it, vi } from "vitest";
import {
  lookupGitHubRepository,
  parseGitHubRepositoryUrl,
} from "@/features/cv-builder/lib/github-repository-adapter";

const repositoryPayload = {
  name: "demo-app",
  full_name: "octocat/demo-app",
  html_url: "https://github.com/octocat/demo-app",
  description: "Demo repository description",
  language: "TypeScript",
  topics: ["frontend", "sample"],
};

type FetchMock = typeof fetch & {
  mock: { calls: Array<[RequestInfo | URL, RequestInit?]> };
};

// Tạo một fetch giả có chuỗi response cố định để test adapter mà không gọi mạng.
function createFetchSequence(...responses: Response[]): FetchMock {
  const fetcher = vi.fn(async () => responses.shift() ?? new Response(null, { status: 500 }));
  return fetcher as unknown as FetchMock;
}

// Tạo response JSON có status/header tùy chỉnh giống giao diện Fetch API của trình duyệt.
function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("GitHub repository adapter", () => {
  // Chấp nhận URL root hợp lệ, slash cuối và suffix .git nhưng chuẩn hóa endpoint.
  it.each([
    ["https://github.com/octocat/demo-app", "https://github.com/octocat/demo-app"],
    ["https://github.com/octocat/demo-app/", "https://github.com/octocat/demo-app"],
    ["https://github.com/octocat/demo-app.git", "https://github.com/octocat/demo-app"],
  ])("chuẩn hóa URL repository %s", (input, canonicalUrl) => {
    expect(parseGitHubRepositoryUrl(input)?.canonicalUrl).toBe(canonicalUrl);
  });

  // Từ chối scheme, host giả, credentials, subpath, query và segment mã hóa nguy hiểm.
  it.each([
    "http://github.com/octocat/demo-app",
    "https://github.com.evil.example/octocat/demo-app",
    "https://evil-github.com/octocat/demo-app",
    "https://user@github.com/octocat/demo-app",
    "https://user:password@github.com/octocat/demo-app",
    "https://github.com:444/octocat/demo-app",
    "https://github.com/octocat/demo-app/issues",
    "https://github.com/octocat/demo-app?tab=readme",
    "https://github.com/octocat//demo-app",
    "https://github.com/octocat/%2Fetc",
    "https://github.com/octocat/demo-app/blob/main/README.md",
    "https://gitlab.com/octocat/demo-app",
  ])("từ chối URL ngoài phạm vi: %s", (input) => {
    expect(parseGitHubRepositoryUrl(input)).toBeNull();
  });

  // Không phát sinh request nếu URL sai và chỉ gọi hai endpoint public cố định nếu hợp lệ.
  it("không tạo request với URL sai và không gửi credential khi URL hợp lệ", async () => {
    const fetcher = createFetchSequence(
      jsonResponse(repositoryPayload),
      jsonResponse({ type: "file", encoding: "base64", size: 0, content: "" }),
    );

    await expect(lookupGitHubRepository("https://github.com/octocat/demo-app/issues", undefined, fetcher))
      .rejects.toMatchObject({ code: "invalid-url" });
    expect(fetcher).not.toHaveBeenCalled();

    await lookupGitHubRepository("https://github.com/octocat/demo-app", undefined, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [metadataUrl, requestOptions] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(metadataUrl).toBe("https://api.github.com/repos/octocat/demo-app");
    expect(requestOptions.credentials).toBe("omit");
    expect(requestOptions.headers).toMatchObject({ Accept: "application/vnd.github+json" });
    expect(requestOptions.headers).not.toHaveProperty("Authorization");
    expect(requestOptions.headers).not.toHaveProperty("X-GitHub-Api-Version");
  });

  // Giải mã README tiếng Việt UTF-8 và chỉ ánh xạ các trường metadata cần thiết.
  it("đọc metadata công khai và README tiếng Việt", async () => {
    const readmeText = "# Dự án mẫu\n\nMô tả giao diện người dùng.";
    const readme = {
      type: "file",
      encoding: "base64",
      size: Buffer.byteLength(readmeText),
      content: Buffer.from(readmeText, "utf8").toString("base64"),
    };
    const fetcher = createFetchSequence(jsonResponse(repositoryPayload), jsonResponse(readme));

    await expect(
      lookupGitHubRepository("https://github.com/octocat/demo-app", undefined, fetcher),
    ).resolves.toEqual({
      name: "demo-app",
      fullName: "octocat/demo-app",
      htmlUrl: "https://github.com/octocat/demo-app",
      description: "Demo repository description",
      primaryLanguage: "TypeScript",
      topics: ["frontend", "sample"],
      readme: { status: "available", content: readmeText },
    });
    expect(fetcher.mock.calls[1][0]).toBe("https://api.github.com/repos/octocat/demo-app/readme");
  });

  // Repository không có description hoặc README vẫn mở được draft cho người dùng tự điền.
  it("cho phép metadata thiếu mô tả và README 404", async () => {
    const fetcher = createFetchSequence(
      jsonResponse({ ...repositoryPayload, description: null, language: null, topics: undefined }),
      jsonResponse({ message: "Not Found" }, 404),
    );

    const result = await lookupGitHubRepository(
      "https://github.com/octocat/demo-app",
      undefined,
      fetcher,
    );
    expect(result.description).toBeNull();
    expect(result.primaryLanguage).toBeNull();
    expect(result.topics).toEqual([]);
    expect(result.readme).toEqual({ status: "missing" });
  });

  // Phân loại 404 mà không khẳng định repository private và đọc header rate-limit chuẩn.
  it("phân loại 404 và rate limit từ response HTTP", async () => {
    const missingFetcher = createFetchSequence(jsonResponse({ message: "Not Found" }, 404));
    await expect(
      lookupGitHubRepository("https://github.com/octocat/demo-app", undefined, missingFetcher),
    ).rejects.toMatchObject({ code: "not-found" });

    const limitedFetcher = createFetchSequence(
      jsonResponse({ message: "API rate limit exceeded" }, 403, {
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": "2000000000",
        "retry-after": "60",
      }),
    );
    await expect(
      lookupGitHubRepository("https://github.com/octocat/demo-app", undefined, limitedFetcher),
    ).rejects.toMatchObject({
      code: "rate-limit",
      details: {
        rateLimitRemaining: 0,
        rateLimitResetAt: 2_000_000_000,
        retryAfterSeconds: 60,
      },
    });
  });

  // Xử lý riêng quyền truy cập, giới hạn request và lỗi 5xx để UI đưa đúng thao tác tiếp theo.
  it.each([
    [401, "forbidden"],
    [403, "forbidden"],
    [429, "rate-limit"],
    [503, "server-error"],
  ] as const)("phân loại HTTP %i", async (status, code) => {
    const fetcher = createFetchSequence(jsonResponse({ message: "GitHub error" }, status));
    await expect(
      lookupGitHubRepository("https://github.com/octocat/demo-app", undefined, fetcher),
    ).rejects.toMatchObject({ code });
  });

  // README lỗi mạng hoặc thiếu quyền chỉ làm mất phần tham khảo, không làm mất metadata hợp lệ.
  it("giữ metadata nếu endpoint README lỗi mạng", async () => {
    let requestCount = 0;
    const fetcher = vi.fn(async () => {
      requestCount += 1;
      if (requestCount === 1) {
        return jsonResponse(repositoryPayload);
      }
      throw new Error("network unavailable");
    }) as unknown as typeof fetch;

    await expect(
      lookupGitHubRepository("https://github.com/octocat/demo-app", undefined, fetcher),
    ).resolves.toMatchObject({
      fullName: "octocat/demo-app",
      readme: { status: "unavailable", reason: "network" },
    });
  });

  // Từ chối response metadata sai host và README không giải mã được UTF-8 hoặc vượt giới hạn.
  it("từ chối URL response không an toàn và README sai cấu trúc", async () => {
    const unsafeFetcher = createFetchSequence(
      jsonResponse({ ...repositoryPayload, html_url: "https://github.com.evil.example/octocat/demo-app" }),
    );
    await expect(
      lookupGitHubRepository("https://github.com/octocat/demo-app", undefined, unsafeFetcher),
    ).rejects.toMatchObject({ code: "invalid-response" });

    const invalidUtf8Fetcher = createFetchSequence(
      jsonResponse(repositoryPayload),
      jsonResponse({ type: "file", encoding: "base64", size: 1, content: "/w==" }),
    );
    await expect(
      lookupGitHubRepository("https://github.com/octocat/demo-app", undefined, invalidUtf8Fetcher),
    ).resolves.toMatchObject({ readme: { status: "unavailable", reason: "invalid-response" } });

    const tooLargeFetcher = createFetchSequence(
      jsonResponse(repositoryPayload),
      jsonResponse({
        type: "file",
        encoding: "base64",
        size: 256 * 1024 + 1,
        content: "",
      }),
    );
    await expect(
      lookupGitHubRepository("https://github.com/octocat/demo-app", undefined, tooLargeFetcher),
    ).resolves.toMatchObject({ readme: { status: "unavailable", reason: "too-large" } });
  });

  // Hủy từ người dùng dừng request và timeout không để loading treo vô hạn.
  it("phân biệt cancellation với timeout", async () => {
    const controller = new AbortController();
    const pendingFetcher = vi.fn(
      (_url: string | URL | Request, options?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        }),
    ) as unknown as typeof fetch;
    const cancelledRequest = lookupGitHubRepository(
      "https://github.com/octocat/demo-app",
      controller.signal,
      pendingFetcher,
    );
    await Promise.resolve();
    controller.abort();
    await expect(cancelledRequest).rejects.toMatchObject({ code: "cancelled" });

    vi.useFakeTimers();
    try {
      const timedRequest = lookupGitHubRepository(
        "https://github.com/octocat/demo-app",
        undefined,
        pendingFetcher,
      );
      const timeoutAssertion = expect(timedRequest).rejects.toMatchObject({ code: "timeout" });
      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(12_000);
      await timeoutAssertion;
    } finally {
      vi.useRealTimers();
    }
  });
});
