export interface GitHubRepositoryPath {
  owner: string;
  repository: string;
  canonicalUrl: string;
}

export type GitHubReadmeUnavailableReason =
  | "rate-limit"
  | "forbidden"
  | "network"
  | "timeout"
  | "invalid-response"
  | "too-large";

export interface GitHubRepositorySource {
  name: string;
  fullName: string;
  htmlUrl: string;
  description: string | null;
  primaryLanguage: string | null;
  topics: string[];
  readme:
    | { status: "available"; content: string }
    | { status: "missing" }
    | {
        status: "unavailable";
        reason: GitHubReadmeUnavailableReason;
      };
}

export type GitHubRepositoryErrorCode =
  | "invalid-url"
  | "not-found"
  | "rate-limit"
  | "forbidden"
  | "server-error"
  | "network"
  | "timeout"
  | "cancelled"
  | "invalid-response"
  | "too-large";

export interface GitHubRepositoryAdapterErrorDetails {
  retryAfterSeconds?: number;
  rateLimitRemaining?: number;
  rateLimitResetAt?: number;
}

// Mã lỗi ổn định giúp giao diện ánh xạ thông báo mà không đọc dữ liệu response thô.
export class GitHubRepositoryError extends Error {
  constructor(
    public readonly code: GitHubRepositoryErrorCode,
    message: string,
    public readonly details: GitHubRepositoryAdapterErrorDetails = {},
  ) {
    super(message);
    this.name = "GitHubRepositoryError";
  }
}

export type GitHubRepositoryLookup = (
  value: string,
  signal?: AbortSignal,
) => Promise<GitHubRepositorySource>;

const REQUEST_TIMEOUT_MS = 12_000;
const REPOSITORY_RESPONSE_LIMIT = 64 * 1024;
const README_RESPONSE_LIMIT = 384 * 1024;
const README_CONTENT_LIMIT = 256 * 1024;

// Chỉ nhận HTTPS ở đúng gốc github.com với hai thành phần owner/repository.
export function parseGitHubRepositoryUrl(value: string): GitHubRepositoryPath | null {
  if (value.length > 2_048) {
    return null;
  }

  try {
    const url = new URL(value.trim());
    if (
      url.protocol !== "https:" ||
      url.hostname.toLowerCase() !== "github.com" ||
      url.username ||
      url.password ||
      url.port ||
      url.search ||
      url.hash
    ) {
      return null;
    }

    const pathMatch = url.pathname.match(/^\/([^/]+)\/([^/]+)\/?$/);
    if (!pathMatch) {
      return null;
    }

    const owner = decodeURIComponent(pathMatch[1]);
    const repositoryInput = decodeURIComponent(pathMatch[2]);
    const repository = repositoryInput.replace(/\.git$/i, "");
    if (
      !/^[a-z0-9](?:[a-z0-9-]{0,38})$/i.test(owner) ||
      !/^[a-z0-9][a-z0-9._-]{0,99}$/i.test(repository) ||
      repository.endsWith(".")
    ) {
      return null;
    }

    return {
      owner,
      repository,
      canonicalUrl: `https://github.com/${owner}/${repository}`,
    };
  } catch {
    return null;
  }
}

interface TimedAbortSignal {
  signal: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
}

// Gộp thời hạn và hủy từ giao diện để cả fetch lẫn đọc response đều có điểm dừng.
function createTimedAbortSignal(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number,
): TimedAbortSignal {
  const controller = new AbortController();
  let timedOut = false;
  const forwardAbort = () => controller.abort();

  if (externalSignal?.aborted) {
    controller.abort();
  } else {
    externalSignal?.addEventListener("abort", forwardAbort, { once: true });
  }

  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      globalThis.clearTimeout(timeoutId);
      externalSignal?.removeEventListener("abort", forwardAbort);
    },
  };
}

// Đọc body theo luồng và dừng sớm khi vượt giới hạn để tránh giữ payload lớn trong bộ nhớ.
async function readBoundedResponseText(
  response: Response,
  byteLimit: number,
): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > byteLimit) {
      throw new GitHubRepositoryError("too-large", "Phản hồi GitHub vượt giới hạn cho phép.");
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      totalBytes += value.byteLength;
      if (totalBytes > byteLimit) {
        await reader.cancel();
        throw new GitHubRepositoryError("too-large", "Phản hồi GitHub vượt giới hạn cho phép.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new GitHubRepositoryError("invalid-response", "GitHub trả về phản hồi không phải UTF-8 hợp lệ.");
  }
}

// Phân tích JSON sau khi giới hạn kích thước và chuyển lỗi cú pháp thành mã dễ xử lý.
async function readJsonResponse(
  response: Response,
  byteLimit: number,
): Promise<unknown> {
  const body = await readBoundedResponseText(response, byteLimit);
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new GitHubRepositoryError("invalid-response", "GitHub trả về dữ liệu không đúng định dạng.");
  }
}

// Kiểm tra các trường metadata cần dùng và bỏ qua hoàn toàn phần response không liên quan.
function normalizeRepositoryMetadata(value: unknown): Omit<GitHubRepositorySource, "readme"> {
  if (typeof value !== "object" || value === null) {
    throw new GitHubRepositoryError("invalid-response", "GitHub thiếu thông tin repository hợp lệ.");
  }

  const record = value as Record<string, unknown>;
  const name = record.name;
  const fullName = record.full_name;
  const htmlUrl = record.html_url;
  const description = record.description;
  const language = record.language;
  const topics = record.topics;

  if (
    typeof name !== "string" ||
    name.trim().length === 0 ||
    name.length > 200 ||
    typeof fullName !== "string" ||
    fullName.length > 300 ||
    typeof htmlUrl !== "string" ||
    (description !== null && typeof description !== "string") ||
    (language !== null && typeof language !== "string") ||
    (topics !== undefined &&
      (!Array.isArray(topics) ||
        topics.length > 100 ||
        topics.some((topic) => typeof topic !== "string" || topic.length > 100)))
  ) {
    throw new GitHubRepositoryError("invalid-response", "Metadata repository không đúng cấu trúc mong đợi.");
  }

  let safeUrl: URL;
  try {
    safeUrl = new URL(htmlUrl);
  } catch {
    throw new GitHubRepositoryError("invalid-response", "URL repository trả về không hợp lệ.");
  }
  const safePath = safeUrl.pathname.match(/^\/([a-z0-9-]+)\/([a-z0-9._-]+)\/?$/i);
  if (
    safeUrl.protocol !== "https:" ||
    safeUrl.hostname !== "github.com" ||
    safeUrl.port ||
    safeUrl.username ||
    safeUrl.password ||
    safeUrl.search ||
    safeUrl.hash ||
    !safePath ||
    safePath[2].toLowerCase() !== name.toLowerCase() ||
    fullName.toLowerCase() !== `${safePath[1]}/${name}`.toLowerCase()
  ) {
    throw new GitHubRepositoryError("invalid-response", "URL repository trả về không an toàn.");
  }

  const normalizedTopics = Array.isArray(topics)
    ? topics.filter((topic): topic is string => typeof topic === "string")
    : [];

  return {
    name,
    fullName,
    htmlUrl: safeUrl.href,
    description: typeof description === "string" ? description : null,
    primaryLanguage: typeof language === "string" ? language : null,
    topics: normalizedTopics,
  };
}

// Giải mã README base64 thành UTF-8 mà không đưa nội dung Markdown vào HTML.
function decodeReadme(value: unknown): string {
  if (typeof value !== "object" || value === null) {
    throw new GitHubRepositoryError("invalid-response", "GitHub không trả về README hợp lệ.");
  }

  const record = value as Record<string, unknown>;
  if (record.type !== "file" || record.encoding !== "base64" || typeof record.content !== "string") {
    if (record.encoding === "none" || (typeof record.size === "number" && record.size > README_CONTENT_LIMIT)) {
      throw new GitHubRepositoryError("too-large", "README vượt giới hạn hiển thị an toàn.");
    }
    throw new GitHubRepositoryError("invalid-response", "README không ở định dạng có thể đọc.");
  }

  if (
    typeof record.size !== "number" ||
    !Number.isInteger(record.size) ||
    record.size < 0 ||
    record.size > README_CONTENT_LIMIT
  ) {
    throw new GitHubRepositoryError("too-large", "README vượt giới hạn hiển thị an toàn.");
  }

  const base64 = record.content.replace(/\s/g, "");
  if (
    base64.length > Math.ceil(README_CONTENT_LIMIT / 3) * 4 + 4 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)
  ) {
    throw new GitHubRepositoryError("invalid-response", "README có dữ liệu mã hóa không hợp lệ.");
  }

  let decoded: string;
  try {
    decoded = atob(base64);
  } catch {
    throw new GitHubRepositoryError("invalid-response", "Không thể giải mã README từ GitHub.");
  }
  if (decoded.length > README_CONTENT_LIMIT || decoded.length !== record.size) {
    throw new GitHubRepositoryError("invalid-response", "Kích thước README không khớp dữ liệu trả về.");
  }

  const bytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new GitHubRepositoryError("invalid-response", "README không phải UTF-8 hợp lệ.");
  }
}

// Chỉ gắn thêm thông tin rate-limit từ header chuẩn, không thử lại tự động.
function getRateLimitDetails(headers: Headers): GitHubRepositoryAdapterErrorDetails {
  // Header không có giá trị phải là undefined, tránh Number(null) bị hiểu nhầm thành 0.
  const readHeaderNumber = (name: string): number | undefined => {
    const rawValue = headers.get(name);
    if (rawValue === null || rawValue.trim() === "") {
      return undefined;
    }
    const value = Number(rawValue);
    return Number.isFinite(value) ? value : undefined;
  };
  const retryAfterSeconds = readHeaderNumber("retry-after");
  const rateLimitRemaining = readHeaderNumber("x-ratelimit-remaining");
  const rateLimitResetAt = readHeaderNumber("x-ratelimit-reset");
  return {
    ...(retryAfterSeconds !== undefined && retryAfterSeconds >= 0 ? { retryAfterSeconds } : {}),
    ...(rateLimitRemaining !== undefined && rateLimitRemaining >= 0 ? { rateLimitRemaining } : {}),
    ...(rateLimitResetAt !== undefined && rateLimitResetAt > 0 ? { rateLimitResetAt } : {}),
  };
}

// Chuyển status HTTP thành nhóm lỗi mà không suy đoán repository riêng tư từ 404.
function createHttpError(response: Response): GitHubRepositoryError {
  const details = getRateLimitDetails(response.headers);
  if (response.status === 404) {
    return new GitHubRepositoryError("not-found", "Không tìm thấy repository công khai này.");
  }
  if (
    response.status === 429 ||
    (response.status === 403 && (details.rateLimitRemaining === 0 || details.retryAfterSeconds !== undefined))
  ) {
    return new GitHubRepositoryError("rate-limit", "GitHub đang giới hạn số yêu cầu.", details);
  }
  if (response.status === 401 || response.status === 403) {
    return new GitHubRepositoryError("forbidden", "GitHub không cho phép truy cập repository này.", details);
  }
  if (response.status >= 500) {
    return new GitHubRepositoryError("server-error", "GitHub đang gặp sự cố tạm thời.");
  }
  return new GitHubRepositoryError("invalid-response", "GitHub không trả về dữ liệu repository hợp lệ.");
}

// Giữ phần lỗi README không nghiêm trọng để metadata repository vẫn dùng được.
function getReadmeUnavailableReason(error: unknown): GitHubReadmeUnavailableReason {
  if (!(error instanceof GitHubRepositoryError)) {
    return "network";
  }
  switch (error.code) {
    case "rate-limit":
    case "forbidden":
    case "network":
    case "timeout":
    case "invalid-response":
    case "too-large":
      return error.code;
    default:
      return "network";
  }
}

// Gọi endpoint public cố định, không gửi header phiên bản tùy chỉnh để tránh CORS preflight; GitHub dùng phiên bản mặc định 2022-11-28.
async function fetchGitHubJson(
  url: string,
  signal: AbortSignal,
  fetcher: typeof fetch,
  byteLimit: number,
): Promise<{ response: Response; body: unknown }> {
  let response: Response;
  try {
    response = await fetcher(url, {
      method: "GET",
      headers: {
        Accept: "application/vnd.github+json",
      },
      credentials: "omit",
      cache: "no-store",
      signal,
    });
  } catch {
    if (signal.aborted) {
      throw new GitHubRepositoryError("cancelled", "Yêu cầu đã được hủy.");
    }
    throw new GitHubRepositoryError("network", "Không thể kết nối tới GitHub.");
  }

  if (!response.ok) {
    throw createHttpError(response);
  }
  return { response, body: await readJsonResponse(response, byteLimit) };
}

// Lấy metadata trước, sau đó đọc README riêng để thiếu README không làm mất phần nguồn hợp lệ.
export async function lookupGitHubRepository(
  value: string,
  signal?: AbortSignal,
  fetcher: typeof fetch = globalThis.fetch,
): Promise<GitHubRepositorySource> {
  const repositoryPath = parseGitHubRepositoryUrl(value);
  if (!repositoryPath) {
    throw new GitHubRepositoryError("invalid-url", "Hãy nhập URL HTTPS dạng github.com/owner/repository.");
  }
  if (signal?.aborted) {
    throw new GitHubRepositoryError("cancelled", "Yêu cầu đã được hủy.");
  }

  const timedSignal = createTimedAbortSignal(signal, REQUEST_TIMEOUT_MS);
  const apiRoot = `https://api.github.com/repos/${encodeURIComponent(repositoryPath.owner)}/${encodeURIComponent(repositoryPath.repository)}`;
  try {
    const repositoryResponse = await fetchGitHubJson(
      apiRoot,
      timedSignal.signal,
      fetcher,
      REPOSITORY_RESPONSE_LIMIT,
    );
    const repository = normalizeRepositoryMetadata(repositoryResponse.body);

    let readme: GitHubRepositorySource["readme"];
    try {
      const readmeResponse = await fetchGitHubJson(
        `${apiRoot}/readme`,
        timedSignal.signal,
        fetcher,
        README_RESPONSE_LIMIT,
      );
      readme = { status: "available", content: decodeReadme(readmeResponse.body) };
    } catch (error) {
      if (signal?.aborted || timedSignal.didTimeout()) {
        throw error;
      }
      if (error instanceof GitHubRepositoryError && error.code === "not-found") {
        readme = { status: "missing" };
      } else {
        readme = { status: "unavailable", reason: getReadmeUnavailableReason(error) };
      }
    }

    return { ...repository, readme };
  } catch (error) {
    if (error instanceof GitHubRepositoryError && error.code !== "cancelled") {
      throw error;
    }
    if (signal?.aborted) {
      throw new GitHubRepositoryError("cancelled", "Yêu cầu đã được hủy.");
    }
    if (timedSignal.didTimeout()) {
      throw new GitHubRepositoryError("timeout", "GitHub phản hồi quá lâu. Hãy thử lại sau.");
    }
    throw new GitHubRepositoryError("network", "Không thể kết nối tới GitHub.");
  } finally {
    timedSignal.cleanup();
  }
}
