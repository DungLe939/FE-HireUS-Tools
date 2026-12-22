// Tập trung toàn bộ nội dung tiếng Việt cho trang Bảng điều khiển (/dashboard).
export const dashboardContent = {
  title: "Bảng điều khiển",
  sectionLabel: "(01) Không gian làm việc",
  greetingPrefix: "Đang đăng nhập với tài khoản",
  guestLabel: "Ứng viên HireUS",
  description:
    "Chọn một công cụ trong bảng bên dưới hoặc dùng thanh điều hướng bên trái để bắt đầu làm việc.",
  activeStatus: "Đang hoạt động",
  upcomingStatus: "Đang phát triển",
  openJobMatching: "Mở Đối chiếu kỹ năng",
  modules: [
    {
      id: "job-matching",
      title: "Đối chiếu kỹ năng",
      description:
        "Tải lên CV PDF, đối chiếu từng yêu cầu tuyển dụng, xác nhận thông tin bóc tách và xem gợi ý cải thiện CV hoặc lộ trình học tập.",
      href: "/job-matching",
      ctaLabel: "Mở Đối chiếu kỹ năng",
      active: true,
    },
    {
      id: "cv-builder",
      title: "Tạo CV",
      description:
        "Đưa dự án GitHub vào CV và chỉnh sửa mô tả để làm rõ phần việc của bạn.",
      href: null,
      ctaLabel: null,
      active: false,
    },
    {
      id: "job-tracking",
      title: "Theo dõi việc làm",
      description:
        "Lưu tin tuyển dụng bạn quan tâm và theo dõi hạn nộp hồ sơ.",
      href: null,
      ctaLabel: null,
      active: false,
    },
    {
      id: "voice-mock-interview",
      title: "Luyện phỏng vấn",
      description:
        "Trả lời câu hỏi bằng giọng nói và xem nhận xét sau buổi phỏng vấn thử.",
      href: "/vmi",
      ctaLabel: "Mở Luyện phỏng vấn",
      active: true,
    },
  ],
} as const;
