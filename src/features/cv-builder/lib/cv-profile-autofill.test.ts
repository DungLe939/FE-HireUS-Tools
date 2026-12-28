import { describe, expect, it } from "vitest";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import { createDemoCv } from "@/features/cv-builder/data/demo-cv";
import {
  applyProfileToEmptyCvFields,
  parseCvProfileData,
} from "@/features/cv-builder/lib/cv-profile-autofill";
import { CvProfileAutoFillSession } from "@/features/cv-builder/lib/cv-profile-autofill-session";
import { getCvDraftFingerprint, isCvDraftDirty } from "@/features/cv-builder/lib/cv-draft-state";

describe("Profile Auto-fill", () => {
  // Xác nhận hồ sơ đầy đủ chỉ bổ sung ba trường đã có mapping và không mutate nguồn.
  it("điền các trường hợp lệ của Profile vào CV trống theo cách immutable", () => {
    const document = createEmptyCv();
    const rawProfile = {
      fullName: "Nguyễn An",
      email: "an@example.test",
      phone: "0900 111 222",
      location: "Không được tự ánh xạ",
    };
    const profile = parseCvProfileData(rawProfile);
    const originalProfile = structuredClone(rawProfile);

    expect(profile).not.toBeNull();
    const result = applyProfileToEmptyCvFields(document, profile!);

    expect(result.filledFields).toEqual(["fullName", "email", "phone"]);
    expect(result.document).not.toBe(document);
    expect(result.document.personalInfo).not.toBe(document.personalInfo);
    expect(result.document.personalInfo).toEqual({
      fullName: "Nguyễn An",
      headline: "",
      email: "an@example.test",
      phone: "0900 111 222",
      location: "",
    });
    expect(result.document.education).toBe(document.education);
    expect(result.document.projects).toBe(document.projects);
    expect(document.personalInfo.fullName).toBe("");
    expect(rawProfile).toEqual(originalProfile);
  });

  // Xác nhận dữ liệu đã có, kể cả email khác Profile, luôn được giữ nguyên.
  it("chỉ bổ sung ô còn trống trên CV đã có một phần thông tin", () => {
    const document = createEmptyCv();
    document.personalInfo.fullName = "Tên do người dùng sửa";
    document.personalInfo.email = "contact@example.test";
    document.personalInfo.phone = "   ";

    const result = applyProfileToEmptyCvFields(document, {
      fullName: "Tên trong Profile",
      email: "profile@example.test",
      phone: "0900 123 456",
    });

    expect(result.filledFields).toEqual(["phone"]);
    expect(result.document.personalInfo.fullName).toBe("Tên do người dùng sửa");
    expect(result.document.personalInfo.email).toBe("contact@example.test");
    expect(result.document.personalInfo.phone).toBe("0900 123 456");
  });

  // Xác nhận dữ liệu sai kiểu hoặc email sai validation bị bỏ qua riêng từng trường.
  it("bỏ qua dữ liệu Profile không hợp lệ và vẫn điền trường hợp lệ khác", () => {
    const document = createEmptyCv();
    const profile = parseCvProfileData({
      fullName: "Lê Mai",
      email: "khong-phai-email",
      phone: 90001234,
      location: "Địa điểm ngoài mapping",
    });

    expect(profile).toEqual({ fullName: "Lê Mai" });
    const result = applyProfileToEmptyCvFields(document, {
      fullName: "Lê Mai",
      email: "khong-phai-email",
      phone: "0900 123 456",
    });

    expect(result.filledFields).toEqual(["fullName", "phone"]);
    expect(result.document.personalInfo.email).toBe("");
  });

  // Xác nhận profile thiếu field hoặc chỉ có khoảng trắng không làm thay đổi CV.
  it("không tạo thay đổi khi Profile thiếu trường phù hợp", () => {
    const document = createEmptyCv();
    const result = applyProfileToEmptyCvFields(document, {
      fullName: "  ",
      email: "",
    });

    expect(result.document).toBe(document);
    expect(result.filledFields).toEqual([]);
    expect(parseCvProfileData(null)).toBeNull();
  });

  // Xác nhận auto-fill sau khi mở CV đã lưu làm dirty nhưng không thay saved baseline.
  it("đưa phần bổ sung vào Dirty State mà không giả làm thao tác Save", () => {
    const savedDocument = createDemoCv();
    savedDocument.personalInfo.phone = "";
    const savedTemplate = "engineering-project-focused" as const;
    const savedBaseline = getCvDraftFingerprint(savedDocument, savedTemplate);
    const result = applyProfileToEmptyCvFields(savedDocument, {
      fullName: "Không ghi đè tên",
      email: "khong-ghi-de@example.test",
      phone: "0900 777 888",
    });

    expect(result.document.personalInfo.fullName).toBe(savedDocument.personalInfo.fullName);
    expect(result.document.personalInfo.email).toBe(savedDocument.personalInfo.email);
    expect(result.document.personalInfo.phone).toBe("0900 777 888");
    expect(isCvDraftDirty(savedBaseline, result.document, savedTemplate)).toBe(true);
    expect(getCvDraftFingerprint(savedDocument, savedTemplate)).toBe(savedBaseline);
  });

  // Xác nhận response chậm không điền lại field người dùng đã sửa rồi chủ động xóa.
  it("bảo vệ field người dùng đã chạm trong lúc Profile còn tải", () => {
    const session = new CvProfileAutoFillSession();
    const request = session.begin("new:0");
    const empty = createEmptyCv();
    const typed = structuredClone(empty);
    typed.personalInfo.email = "user@example.test";
    session.markUserChanges(empty, typed);
    const cleared = structuredClone(typed);
    cleared.personalInfo.email = "";
    session.markUserChanges(typed, cleared);

    const result = session.apply(request, cleared, {
      fullName: "Profile Name",
      email: "profile@example.test",
      phone: "0900 000 000",
    });

    expect(result?.document.personalInfo.fullName).toBe("Profile Name");
    expect(result?.document.personalInfo.phone).toBe("0900 000 000");
    expect(result?.document.personalInfo.email).toBe("");
    expect(result?.filledFields).not.toContain("email");
  });

  // Xác nhận response của CV cũ và lượt Strict Mode đã cleanup không được áp dụng.
  it("bỏ response stale sau khi đổi CV hoặc khởi động lại effect", () => {
    const session = new CvProfileAutoFillSession();
    const oldRequest = session.begin("record:cv-a");
    const currentRequest = session.begin("record:cv-b");
    const document = createEmptyCv();

    expect(session.apply(oldRequest, document, { fullName: "CV cũ" })).toBeNull();
    expect(
      session.apply(currentRequest, document, { fullName: "CV hiện tại" })?.document
        .personalInfo.fullName,
    ).toBe("CV hiện tại");

    const strictModeSession = new CvProfileAutoFillSession();
    const abandonedRequest = strictModeSession.begin("new:0");
    strictModeSession.invalidate(abandonedRequest);
    const strictModeRequest = strictModeSession.begin("new:0");
    expect(
      strictModeSession.apply(abandonedRequest, document, { fullName: "Cũ" }),
    ).toBeNull();
    expect(
      strictModeSession.apply(strictModeRequest, document, { fullName: "Mới" })
        ?.document.personalInfo.fullName,
    ).toBe("Mới");
  });

  // Xác nhận một session chỉ xử lý response khởi tạo, không theo dõi thay đổi Profile liên tục.
  it("không áp dụng lại response Profile trong cùng một lượt CV", () => {
    const session = new CvProfileAutoFillSession();
    const request = session.begin("new:0");
    const document = createEmptyCv();

    session.apply(request, document, { fullName: "Profile lúc tạo CV" });
    expect(
      session.apply(request, document, { fullName: "Profile đã thay đổi" }),
    ).toBeNull();
  });
});
