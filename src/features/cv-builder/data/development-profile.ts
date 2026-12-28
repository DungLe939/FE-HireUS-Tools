import type { CvProfileData } from "@/features/cv-builder/types/cv-profile";
import type { DevelopmentProfileScenario } from "@/features/cv-builder/lib/cv-profile-settings";

type ProfileFixtureScenario = Exclude<
  DevelopmentProfileScenario,
  "off" | "unavailable" | "error"
>;

// Các giá trị .test và số điện thoại giả chỉ phục vụ thao tác kiểm thử thủ công.
const DEVELOPMENT_PROFILE_FIXTURES: Record<ProfileFixtureScenario, CvProfileData> = {
  complete: {
    fullName: "Nguyễn An Demo",
    email: "nguyen.an@example.test",
    phone: "0900 111 222",
  },
  incomplete: {
    fullName: "Lê Mai Demo",
  },
  invalid: {
    fullName: "Trần Minh Demo",
    email: "email-khong-hop-le",
    phone: "0900 333 444",
  },
  delayed: {
    fullName: "Phạm Huy Demo",
    email: "pham.huy@example.test",
    phone: "0900 555 666",
  },
};

// Trả fixture đúng kịch bản; các trường thiếu được giữ thiếu để người dùng tự nhập.
export function getDevelopmentCvProfileFixture(
  scenario: ProfileFixtureScenario,
): CvProfileData {
  return { ...DEVELOPMENT_PROFILE_FIXTURES[scenario] };
}
