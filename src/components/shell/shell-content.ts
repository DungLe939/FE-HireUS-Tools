// Nhãn tiếng Việt dùng chung cho khung App Shell và thanh điều hướng Icon Rail 72px.
export const shellContent = {
  homeLabel: "Về trang chủ HireUS",
  navLabel: "Điều hướng khu vực làm việc",
  accountLabel: "Tài khoản",
  accountWithEmail: (email: string) => `Tài khoản (${email})`,
  signOutLabel: "Đăng xuất",
  signingOutLabel: "Đang đăng xuất…",
} as const;
