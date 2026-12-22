import type {
  AccessTokenOptions,
  AuthSessionContext,
  SessionExpiredContext,
} from "@/lib/auth/auth-session";
import { executeAuthenticatedFetch } from "@/lib/auth/authenticated-fetch";
import {
  createCvProfileAbortError,
  type CvProfileAdapter,
  type CvProfileLoadResult,
} from "@/features/cv-builder/lib/cv-profile-adapter";

export interface CvProfileHttpAdapterOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetcher?: typeof fetch;
  getAccessToken: (options?: AccessTokenOptions) => Promise<string | null>;
  onUnauthorized?: (context?: SessionExpiredContext) => void;
  getSessionContext?: () => AuthSessionContext;
  expectedAccountEpoch?: number;
  expectedUserId?: string | null;
}

// Đọc Profile thật từ GET /api/v1/me/profile theo đúng phiên ban đầu; không fallback fixture khi API lỗi.
export function createCvProfileHttpAdapter(
  options: CvProfileHttpAdapterOptions,
): CvProfileAdapter {
  const baseUrl = (
    options.baseUrl ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:3001"
  ).replace(/\/+$/, "");
  const timeoutMs = options.timeoutMs ?? 15_000;
  const fetcher = options.fetcher ?? fetch;

  return {
    async load(signal: AbortSignal): Promise<CvProfileLoadResult> {
      const fetchResult = await executeAuthenticatedFetch({
        url: `${baseUrl}/api/v1/me/profile`,
        method: "GET",
        timeoutMs,
        fetcher,
        signal,
        requireAuth: true,
        auth: {
          getAccessToken: options.getAccessToken,
          onUnauthorized: options.onUnauthorized,
          getSessionContext: options.getSessionContext,
          expectedAccountEpoch: options.expectedAccountEpoch,
          expectedUserId: options.expectedUserId,
        },
      });

      if (fetchResult.status === "aborted" || fetchResult.status === "stale-session") {
        throw createCvProfileAbortError();
      }
      if (fetchResult.status === "missing-token" || fetchResult.status === "unauthorized") {
        return { status: "unavailable" };
      }
      if (fetchResult.status === "timeout" || fetchResult.status === "network-error") {
        return { status: "error", reason: "request-failed" };
      }

      const response = fetchResult.response;
      if (response.status === 404) {
        return { status: "unavailable" };
      }
      if (!response.ok) {
        return { status: "error", reason: "request-failed" };
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        if (signal.aborted) {
          throw createCvProfileAbortError();
        }
        return { status: "error", reason: "request-failed" };
      }

      if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
        return { status: "error", reason: "request-failed" };
      }

      const raw = payload as Record<string, unknown>;
      return {
        status: "ready",
        profile: {
          fullName: typeof raw.fullName === "string" ? raw.fullName : undefined,
          email: typeof raw.email === "string" ? raw.email : undefined,
          phone: typeof raw.phone === "string" ? raw.phone : undefined,
        },
        source: "account",
      };
    },
  };
}
