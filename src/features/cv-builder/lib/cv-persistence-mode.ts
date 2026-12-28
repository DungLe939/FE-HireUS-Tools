import type { AuthStatus } from "@/lib/auth/auth-session";

export type CvPersistenceMode =
  | "checking"
  | "backend"
  | "auth-expired"
  | "development-local"
  | "auth-required"
  | "unavailable";

export interface ResolveCvPersistenceModeInput {
  authStatus: AuthStatus;
  developmentStorageOptIn: boolean | null;
  nodeEnv: string | undefined;
}

// Quyết định nguồn dữ liệu chính cho CV Builder theo trạng thái Auth trước, sau đó mới xét Development Storage opt-in.
// Tài khoản đã đăng nhập luôn ưu tiên Backend API và không fallback về localStorage khi lỗi.
export function resolveCvPersistenceMode(
  input: ResolveCvPersistenceModeInput,
): CvPersistenceMode {
  if (input.authStatus === "checking") {
    return "checking";
  }
  if (input.authStatus === "authenticated") {
    return "backend";
  }
  if (input.authStatus === "expired") {
    return "auth-expired";
  }
  if (input.nodeEnv === "development") {
    if (input.developmentStorageOptIn === null) {
      return "checking";
    }
    if (input.developmentStorageOptIn) {
      return "development-local";
    }
  }
  if (input.authStatus === "unauthenticated") {
    return "auth-required";
  }
  return "unavailable";
}

// Quy tắc chọn nguồn lưu trữ cho Achievement Library tách biệt cờ opt-in Development nhưng luôn ưu tiên Backend khi đã đăng nhập.
export function resolveAchievementPersistenceMode(
  input: ResolveCvPersistenceModeInput,
): CvPersistenceMode {
  return resolveCvPersistenceMode(input);
}

// Tạo khóa ranh giới tài khoản phân biệt rõ Guest, Development Storage, User A/B và accountEpoch.
export function buildAccountScopeKey(input: {
  persistenceMode: CvPersistenceMode;
  userId?: string | null;
  accountEpoch: number;
}): string {
  const identity =
    input.persistenceMode === "backend"
      ? input.userId || "authenticated-unknown"
      : input.persistenceMode === "development-local"
        ? "development-local"
        : "guest";
  return `${input.persistenceMode}:${identity}:epoch-${input.accountEpoch}`;
}

// Tạo khóa phạm vi cho SeekerBot nhằm reset hội thoại, pending suggestions và hủy request AI khi đổi tài khoản hoặc CV.
export function buildAssistantScopeKey(input: {
  persistenceMode: CvPersistenceMode;
  userId?: string | null;
  accountEpoch: number;
  recordId?: string;
  startingPoint: string;
}): string {
  const accountKey = buildAccountScopeKey({
    persistenceMode: input.persistenceMode,
    userId: input.userId,
    accountEpoch: input.accountEpoch,
  });
  return `${accountKey}:${input.recordId ?? "new"}:${input.startingPoint}`;
}
