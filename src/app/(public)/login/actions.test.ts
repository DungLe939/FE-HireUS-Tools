import { beforeEach, describe, expect, it, vi } from "vitest";
import { origin } from "@/lib/supabase/config";

const mocks = vi.hoisted(() => ({
  redirect: vi.fn(),
  serverClient: vi.fn(),
}));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/lib/supabase/server", () => ({ serverClient: mocks.serverClient }));

import { signIn, signInWithEmail, signUpWithEmail } from "./actions";

// Tạo form test như hidden fields và password fields do trình duyệt gửi tới Server Action.
function makeForm(values: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(values)) form.set(key, value);
  return form;
}

// Mock Supabase auth client để kiểm tra redirect mà không gọi provider thật.
function makeClient(auth: Record<string, unknown>) {
  return { auth };
}

describe("login Server Actions redirect contract", () => {
  beforeEach(() => {
    mocks.redirect.mockReset();
    mocks.serverClient.mockReset();
  });

  // Login không có next dùng dashboard làm đích mặc định.
  it("chuyển login email thành công về /dashboard khi không có deep link", async () => {
    const client = makeClient({
      signInWithPassword: vi.fn().mockResolvedValue({
        data: { session: { access_token: "test-token" } },
        error: null,
      }),
    });
    mocks.serverClient.mockResolvedValue(client);
    await signInWithEmail(null, makeForm({ email: "member@example.test", password: "password" }));
    expect(mocks.redirect).toHaveBeenCalledWith("/dashboard");
  });

  // Email login giữ pathname cùng query đã được sanitizer cho phép.
  it("giữ CV deep link và query sau login email", async () => {
    const nextPath = "/cv-builder/cv-a?tab=skills&view=preview";
    const client = makeClient({
      signInWithPassword: vi.fn().mockResolvedValue({
        data: { session: { access_token: "test-token" } },
        error: null,
      }),
    });
    mocks.serverClient.mockResolvedValue(client);
    await signInWithEmail(null, makeForm({
      email: "member@example.test",
      password: "password",
      next: nextPath,
    }));
    expect(mocks.redirect).toHaveBeenCalledWith(nextPath);
  });

  // Unconfirmed signup không có session nên chỉ trả trạng thái chờ email, không redirect vào protected route.
  it("giữ trạng thái xác nhận email khi signup chưa cấp session", async () => {
    const client = makeClient({
      signUp: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    });
    mocks.serverClient.mockResolvedValue(client);
    const result = await signUpWithEmail(null, makeForm({
      email: "new@example.test",
      password: "long-enough-password",
      confirm: "long-enough-password",
      next: "/vmi/session-a/room?language=vi",
    }));
    expect(result.error).toBeNull();
    expect(result.nextPath).toBe("/vmi/session-a/room?language=vi");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  // OAuth initiation ghi deep link đã làm sạch vào callback PKCE, không thực hiện Google login thật.
  it("truyền safe deep link vào Google OAuth callback", async () => {
    const client = makeClient({
      signInWithOAuth: vi.fn().mockResolvedValue({
        data: { url: "https://accounts.google.test/oauth" },
        error: null,
      }),
    });
    mocks.serverClient.mockResolvedValue(client);
    await signIn(makeForm({ next: "/job-matching?tab=skillGap&offset=2" }));
    const options = (client.auth.signInWithOAuth as ReturnType<typeof vi.fn>).mock.calls[0][0].options;
    const callback = new URL(options.redirectTo);
    expect(callback.origin).toBe(origin);
    expect(callback.pathname).toBe("/auth/callback");
    expect(callback.searchParams.get("next")).toBe("/job-matching?tab=skillGap&offset=2");
    expect(mocks.redirect).toHaveBeenCalledWith("https://accounts.google.test/oauth");
  });

  // External next không được lưu vào callback và thay bằng fallback dashboard.
  it("chặn external next trong OAuth initiation", async () => {
    const client = makeClient({
      signInWithOAuth: vi.fn().mockResolvedValue({
        data: { url: "https://accounts.google.test/oauth" },
        error: null,
      }),
    });
    mocks.serverClient.mockResolvedValue(client);
    await signIn(makeForm({ next: "https://attacker.example/redirect" }));
    const options = (client.auth.signInWithOAuth as ReturnType<typeof vi.fn>).mock.calls[0][0].options;
    expect(new URL(options.redirectTo).searchParams.get("next")).toBe("/dashboard");
  });

  // Cả email login lẫn Google OAuth đều từ chối hidden next bị lặp thay vì chọn một giá trị ngẫu nhiên.
  it("dùng /dashboard khi next bị lặp trong email login hoặc OAuth initiation", async () => {
    const client = makeClient({
      signInWithPassword: vi.fn().mockResolvedValue({
        data: { session: { access_token: "test-token" } },
        error: null,
      }),
      signInWithOAuth: vi.fn().mockResolvedValue({
        data: { url: "https://accounts.google.test/oauth" },
        error: null,
      }),
    });
    mocks.serverClient.mockResolvedValue(client);

    const emailForm = makeForm({ email: "member@example.test", password: "password" });
    emailForm.append("next", "/cv-builder/cv-a");
    emailForm.append("next", "https://attacker.example/redirect");
    await signInWithEmail(null, emailForm);
    expect(mocks.redirect).toHaveBeenCalledWith("/dashboard");

    mocks.redirect.mockClear();
    const oauthForm = new FormData();
    oauthForm.append("next", "/cv-builder/cv-a");
    oauthForm.append("next", "//attacker.example/redirect");
    await signIn(oauthForm);
    const options = (client.auth.signInWithOAuth as ReturnType<typeof vi.fn>).mock.calls[0][0].options;
    expect(new URL(options.redirectTo).searchParams.get("next")).toBe("/dashboard");
  });
});
