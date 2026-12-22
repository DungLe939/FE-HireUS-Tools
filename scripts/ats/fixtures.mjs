// Bộ dữ liệu CV tổng hợp (fake data hoàn toàn, không dùng PII thật) phục vụ ATS-01 Technical Spike.

/** @typedef {"modern-clean" | "engineering-project-focused" | "harvard-classic"} CvTemplateId */

export const SPIKE_TEMPLATE_IDS = [
  "modern-clean",
  "engineering-project-focused",
  "harvard-classic",
];

// Thứ tự tiêu đề mục kỳ vọng theo đúng JSX của từng mẫu CV để kiểm tra reading order sau khi trích xuất text.
export const EXPECTED_SECTION_ORDER_BY_TEMPLATE = {
  "modern-clean": [
    "Tóm tắt chuyên môn",
    "Kinh nghiệm",
    "Học vấn",
    "Dự án",
    "Kỹ năng",
    "Thành tựu",
    "Liên kết",
  ],
  "engineering-project-focused": [
    "Tóm tắt kỹ thuật",
    "Kỹ năng kỹ thuật",
    "Dự án kỹ thuật",
    "Kinh nghiệm",
    "Học vấn",
    "Thành tựu",
    "Liên kết",
  ],
  "harvard-classic": [
    "Mục tiêu / Tóm tắt",
    "Học vấn",
    "Kinh nghiệm",
    "Dự án",
    "Kỹ năng",
    "Thành tựu",
    "Liên kết",
  ],
};

// Tạo fixture CV tiếng Anh 1 trang gọn với đầy đủ mục và liên kết HTTPS.
function createEnOnePageFixture() {
  return {
    id: "en-one-page",
    expectedMinPages: 1,
    expectedMaxPages: 1,
    document: {
      personalInfo: {
        fullName: "Alex Tran Demo",
        headline: "Backend & Full-stack Software Intern",
        email: "alex.tran@example.test",
        phone: "+84 900 111 222",
        location: "Ho Chi Minh City, Vietnam",
      },
      summary:
        "Computer Science undergraduate focusing on reliable REST APIs, PostgreSQL schema design, and automated testing.",
      education: [
        {
          id: "edu-en-1",
          school: "Example University of Science",
          program: "B.Sc. in Computer Science",
          period: "2023 - 2027",
          details:
            "GPA: 3.7/4.0. Coursework: Database Systems, Software Engineering, Computer Networks.",
        },
      ],
      experience: [
        {
          id: "exp-en-1",
          organization: "HireUS Demo Lab",
          role: "Software Engineering Intern",
          period: "06/2026 - 08/2026",
          description:
            "- [EN-EXP-1] Built TypeScript validation pipelines and Vitest regression suites.\n- [EN-EXP-2] Optimized PostgreSQL queries with explicit pagination and ownership checks.",
        },
      ],
      projects: [
        {
          id: "proj-en-1",
          name: "Badminton Court Booking Portal",
          technologies: "Next.js, TypeScript, PostgreSQL",
          description:
            "- [EN-PROJ-1] Designed responsive schedule views and form validation for student teams.",
        },
        {
          id: "proj-en-2",
          name: "ATS Document Verification Utility",
          technologies: "Node.js, Playwright, Python",
          description:
            "- [EN-PROJ-2] Verified text layer extraction, hyperlinks, and layout consistency.",
        },
      ],
      skills: [
        { id: "skill-en-1", name: "TypeScript" },
        { id: "skill-en-2", name: "React" },
        { id: "skill-en-3", name: "Next.js" },
        { id: "skill-en-4", name: "NestJS" },
        { id: "skill-en-5", name: "PostgreSQL" },
        { id: "skill-en-6", name: "Playwright" },
      ],
      achievements: [
        {
          id: "ach-en-1",
          title: "Second Prize, Faculty Software Showcase 2026",
          description:
            "Delivered end-to-end persistence integration and automated browser QA.",
        },
      ],
      links: [
        {
          id: "link-en-1",
          label: "GitHub Repository",
          url: "https://github.com/example-demo/hireus-sample",
        },
        {
          id: "link-en-2",
          label: "Portfolio Showcase",
          url: "https://portfolio.example.test/alex-tran",
        },
      ],
    },
    mustContainTokens: [
      "Alex Tran Demo",
      "alex.tran@example.test",
      "+84 900 111 222",
      "Example University of Science",
      "[EN-EXP-1]",
      "[EN-EXP-2]",
      "[EN-PROJ-1]",
      "[EN-PROJ-2]",
      "TypeScript",
      "Playwright",
      "Second Prize, Faculty Software Showcase 2026",
      "GitHub Repository",
      "Portfolio Showcase",
    ],
    uniqueMarkers: [
      "Alex Tran Demo",
      "[EN-EXP-1]",
      "[EN-EXP-2]",
      "[EN-PROJ-1]",
      "[EN-PROJ-2]",
    ],
    expectedUrls: [
      "https://github.com/example-demo/hireus-sample",
      "https://portfolio.example.test/alex-tran",
    ],
  };
}

// Tạo fixture CV tiếng Việt giàu dấu thanh và tổ hợp nguyên âm đặc thù (ă, â, đ, ê, ô, ơ, ư).
function createViAccentedFixture() {
  return {
    id: "vi-accented",
    expectedMinPages: 1,
    expectedMaxPages: 2,
    document: {
      personalInfo: {
        fullName: "Nguyễn Thị Bảo Trâm",
        headline: "Thực tập sinh Phát triển Phần mềm Full-stack",
        email: "bao.tram@example.test",
        phone: "0900 222 333",
        location: "Quận 5, TP. Hồ Chí Minh",
      },
      summary:
        "Sinh viên ngành Kỹ thuật Phần mềm định hướng xây dựng ứng dụng web chuẩn mực, bảo đảm hiển thị tiếng Việt có dấu đầy đủ (ă, â, đ, ê, ô, ơ, ư; huyền, sắc, hỏi, ngã, nặng) và lưu trữ dữ liệu nhất quán.",
      education: [
        {
          id: "edu-vi-1",
          school: "Trường Đại học Khoa học Tự nhiên — Minh họa",
          program: "Cử nhân Kỹ thuật Phần mềm",
          period: "2023 — 2027",
          details:
            "- Điểm trung bình tích lũy: 3.68/4.0.\n- Đồ án tiêu biểu: Hệ thống hỗ trợ tạo hồ sơ nghề nghiệp và luyện phỏng vấn.",
        },
      ],
      experience: [
        {
          id: "exp-vi-1",
          organization: "Phòng Thí Nghiệm Kỹ Thuật Phần Mềm Minh Họa",
          role: "Thực tập sinh Kỹ sư Frontend & Kiểm thử",
          period: "06/2026 — 09/2026",
          description:
            "- [VI-EXP-1] Thiết kế giao diện nhập liệu tiếng Việt có dấu rõ ràng, giữ trạng thái bản nháp an toàn khi mất mạng.\n- [VI-EXP-2] Viết bộ kiểm thử tự động kiểm tra bố cục trang in A4 và đối chiếu phông chữ Inter tiếng Việt.",
        },
        {
          id: "exp-vi-2",
          organization: "Nhóm Phát Triển Dự Án Sinh Viên",
          role: "Thành viên Phát triển Backend NestJS",
          period: "01/2026 — 05/2026",
          description:
            "- [VI-EXP-3] Chuẩn hóa hợp đồng REST API trả mã lỗi tiếng Việt dễ hiểu, kiểm soát xung đột phiên bản dữ liệu.",
        },
      ],
      projects: [
        {
          id: "proj-vi-1",
          name: "Nền tảng Quản lý Thư viện Sách Điện tử",
          technologies: "Next.js, TypeScript, Supabase PostgreSQL",
          description:
            "- [VI-PROJ-1] Xây dựng bộ lọc đa điều kiện, sắp xếp kết quả nhanh và phân quyền theo tài khoản người đọc.",
        },
        {
          id: "proj-vi-2",
          name: "Công cụ Kết xuất Hồ sơ Chuẩn ATS",
          technologies: "Playwright, Chromium Print Engine, CSS @page",
          description:
            "- [VI-PROJ-2] Khảo sát lớp văn bản PDF hỗ trợ tìm kiếm chữ tiếng Việt và giữ nguyên liên kết ngoài.",
        },
      ],
      skills: [
        { id: "skill-vi-1", name: "TypeScript & JavaScript" },
        { id: "skill-vi-2", name: "React & Next.js" },
        { id: "skill-vi-3", name: "NestJS & REST API" },
        { id: "skill-vi-4", name: "PostgreSQL & RLS" },
        { id: "skill-vi-5", name: "Kiểm thử Tự động" },
        { id: "skill-vi-6", name: "Thiết kế Giao diện Truy cập" },
      ],
      achievements: [
        {
          id: "ach-vi-1",
          title: "Giải Nhì Nghiên cứu Khoa học Sinh viên 2026",
          description:
            "Hoàn thiện kiến trúc kiểm thử tích hợp hai tài khoản cô lập dữ liệu và phục hồi lỗi xung đột.",
        },
        {
          id: "ach-vi-2",
          title: "Học bổng Khuyến khích Học tập Học kỳ II",
          description:
            "Đạt thành tích học tập xuất sắc ở nhóm môn Công nghệ Phần mềm và Cơ sở dữ liệu.",
        },
      ],
      links: [
        {
          id: "link-vi-1",
          label: "Hồ sơ GitHub cá nhân",
          url: "https://github.com/example-demo/bao-tram-cv",
        },
        {
          id: "link-vi-2",
          label: "Trang giới thiệu dự án",
          url: "https://example.test/bao-tram-portfolio",
        },
      ],
    },
    mustContainTokens: [
      "Nguyễn Thị Bảo Trâm",
      "bao.tram@example.test",
      "0900 222 333",
      "Quận 5, TP. Hồ Chí Minh",
      "Trường Đại học Khoa học Tự nhiên — Minh họa",
      "Phòng Thí Nghiệm Kỹ Thuật Phần Mềm Minh Họa",
      "[VI-EXP-1]",
      "[VI-EXP-2]",
      "[VI-EXP-3]",
      "[VI-PROJ-1]",
      "[VI-PROJ-2]",
      "PostgreSQL & RLS",
      "Giải Nhì Nghiên cứu Khoa học Sinh viên 2026",
      "Hồ sơ GitHub cá nhân",
      "Trang giới thiệu dự án",
    ],
    uniqueMarkers: [
      "Nguyễn Thị Bảo Trâm",
      "[VI-EXP-1]",
      "[VI-EXP-2]",
      "[VI-EXP-3]",
      "[VI-PROJ-1]",
      "[VI-PROJ-2]",
    ],
    expectedUrls: [
      "https://github.com/example-demo/bao-tram-cv",
      "https://example.test/bao-tram-portfolio",
    ],
  };
}

// Tạo fixture CV nhiều trang có đoạn tóm tắt > 260 ký tự và 6 mục kinh nghiệm dài để kiểm tra ranh giới ngắt trang.
function createViMultiPageLongFixture() {
  const experience = [];
  const mustContainTokens = [
    "Phạm Hoàng Minh Khôi",
    "minh.khoi@example.test",
    "0900 333 444",
    "TP. Thủ Đức, TP. Hồ Chí Minh",
    "Trường Đại học Công nghệ Thông tin — Minh họa",
    "Cao đẳng Thực hành Phần mềm — Minh họa",
    "Hệ thống Điều phối Thực tập Sinh viên",
    "Cổng Quản lý Đề tài Nghiên cứu Khoa học",
    "PostgreSQL & Tối ưu Truy vấn",
    "Giải Nhất Cuộc thi Thiết kế Hệ thống Web 2026",
    "Kho mã nguồn GitHub chính",
    "Hồ sơ năng lực trực tuyến",
    "Tài liệu nghiên cứu ATS PDF",
  ];
  const uniqueMarkers = ["Phạm Hoàng Minh Khôi"];

  const teamNames = [
    "Nhóm Kỹ thuật Biểu mẫu & Xác thực",
    "Nhóm Quản trị Thư viện Thành tựu",
    "Nhóm Tích hợp Hồ sơ Cá nhân",
    "Nhóm Lịch Phỏng vấn & Trợ lý AI",
    "Nhóm Đối chiếu Dữ liệu Báo cáo",
    "Nhóm Tra cứu & Xuất Tài liệu A4",
  ];

  for (let i = 0; i < teamNames.length; i += 1) {
    const idx = String(i + 1).padStart(2, "0");
    const m1 = `[KN-${idx}-B1]`;
    const m2 = `[KN-${idx}-B2]`;
    const m3 = `[KN-${idx}-B3]`;
    mustContainTokens.push(teamNames[i], m1, m2, m3);
    uniqueMarkers.push(m1, m2, m3);

    experience.push({
      id: `exp-long-${idx}`,
      organization: teamNames[i],
      role: `Kỹ sư Phát triển Giao diện & Dữ liệu Đợt ${idx}`,
      period: `0${i + 1}/2026 — 0${i + 2}/2026`,
      description: [
        `- ${m1} Thiết kế bố cục tiếng Việt có dấu cho màn hình tổng quan, biểu mẫu chỉnh sửa nhiều mục và bảng quản lý phiên bản dữ liệu.`,
        `- ${m2} Xây dựng cơ chế kiểm tra tính toàn vẹn đầu vào, điều hướng bàn phím đầy đủ và thông báo lỗi rõ ràng theo từng trường.`,
        `- ${m3} Đối chiếu bản in khổ A4 dọc, bảo đảm chữ không bị cắt ngang giữa ranh giới trang và giữ nguyên siêu liên kết ngoài.`,
      ].join("\n"),
    });
  }

  return {
    id: "vi-multi-page-long",
    expectedMinPages: 2,
    expectedMaxPages: 4,
    document: {
      personalInfo: {
        fullName: "Phạm Hoàng Minh Khôi",
        headline: "Kỹ sư Phần mềm Web & Hệ thống Dữ liệu (Ứng viên Thực tập)",
        email: "minh.khoi@example.test",
        phone: "0900 333 444",
        location: "TP. Thủ Đức, TP. Hồ Chí Minh",
      },
      // Đoạn tóm tắt vượt 260 ký tự để kiểm tra khả năng xuống dòng, widows/orphans và phân mảnh trang tự nhiên.
      summary:
        "Sinh viên năm tư chuyên ngành Công nghệ Phần mềm với kinh nghiệm thực chiến qua nhiều đồ án web đa tầng, thiết kế cơ sở dữ liệu quan hệ, kiểm thử hồi quy và tối ưu quy trình xuất tài liệu tiếng Việt. Luôn chú trọng tính rõ ràng của mã nguồn, khả năng bảo trì dài hạn, tách bạch quyền truy cập dữ liệu theo từng tài khoản và trải nghiệm đọc nhất quán trên cả bản xem trước lẫn tệp PDF xuất ra cho nhà tuyển dụng.",
      education: [
        {
          id: "edu-long-1",
          school: "Trường Đại học Công nghệ Thông tin — Minh họa",
          program: "Cử nhân Công nghệ Phần mềm (Chương trình Chuẩn)",
          period: "2023 — 2027",
          details:
            "- Điểm trung bình: 3.74/4.0; hoàn thành các môn Phân tích Thiết kế Hệ thống, Cơ sở Dữ liệu Nâng cao và Kiểm thử Phần mềm.\n- Tham gia nhóm nghiên cứu quy trình chuẩn hóa hồ sơ ứng tuyển cho sinh viên kỹ thuật.",
        },
        {
          id: "edu-long-2",
          school: "Cao đẳng Thực hành Phần mềm — Minh họa",
          program: "Chứng chỉ Chuyên đề Kiến trúc Web & Bảo mật Ứng dụng",
          period: "06/2025 — 12/2025",
          details:
            "Thực hành rà soát lỗ hổng điều hướng chuyển tiếp, xác thực phiên JWT và phân quyền dữ liệu mức hàng.",
        },
      ],
      experience,
      projects: [
        {
          id: "proj-long-1",
          name: "Hệ thống Điều phối Thực tập Sinh viên",
          technologies: "Next.js 16, React 19, NestJS, Supabase PostgreSQL",
          description:
            "- [DA-01-B1] Phát triển luồng tạo và cập nhật hồ sơ có khóa phiên bản lạc quan, ngăn ghi đè nhầm khi mở hai tab song song.\n- [DA-01-B2] Triển khai bộ kiểm thử trình duyệt thật với Edge và Playwright cho toàn bộ luồng xác thực.",
        },
        {
          id: "proj-long-2",
          name: "Cổng Quản lý Đề tài Nghiên cứu Khoa học",
          technologies: "TypeScript, PostgreSQL, Vitest, REST API",
          description:
            "- [DA-02-B1] Thiết kế bộ chuyển đổi dữ liệu tài liệu có kiểm tra biên kích thước UTF-8 và khóa thành phần.",
        },
        {
          id: "proj-long-3",
          name: "Trình Biên soạn Hồ sơ Kỹ thuật Chuẩn In Ấn",
          technologies: "CSS Modules, @page Print CSS, Chromium PDF",
          description:
            "- [DA-03-B1] Đồng bộ hiển thị phông chữ tiếng Việt, dấu đầu dòng và siêu liên kết có thể nhấn trực tiếp trong PDF.",
        },
        {
          id: "proj-long-4",
          name: "Bộ Kiểm thử Hồi quy Đa Ngôn ngữ",
          technologies: "Python, PyMuPDF, pypdf, Node.js",
          description:
            "- [DA-04-B1] Tự động trích xuất văn bản không dùng OCR để kiểm tra thứ tự đọc và độ nguyên vẹn ký tự tiếng Việt.",
        },
      ],
      skills: [
        { id: "sk-long-01", name: "TypeScript (Strict Mode)" },
        { id: "sk-long-02", name: "React 19 & Next.js App Router" },
        { id: "sk-long-03", name: "NestJS & CommonJS" },
        { id: "sk-long-04", name: "PostgreSQL & Tối ưu Truy vấn" },
        { id: "sk-long-05", name: "Row Level Security (RLS)" },
        { id: "sk-long-06", name: "Playwright & Chromium Headless" },
        { id: "sk-long-07", name: "Vitest & Jest Unit/E2E" },
        { id: "sk-long-08", name: "HTML5 & CSS Modules" },
        { id: "sk-long-09", name: "Print CSS (@page / A4)" },
        { id: "sk-long-10", name: "RESTful API Contracts" },
        { id: "sk-long-11", name: "Git Workflow & Code Review" },
        { id: "sk-long-12", name: "Tiếng Việt & Tiếng Anh Kỹ thuật" },
      ],
      achievements: [
        {
          id: "ach-long-1",
          title: "Giải Nhất Cuộc thi Thiết kế Hệ thống Web 2026",
          description:
            "Được hội đồng đánh giá cao về tính ổn định của cơ chế lưu trữ và độ tin cậy của bộ kiểm thử tự động.",
        },
        {
          id: "ach-long-2",
          title: "Sinh viên Tiêu biểu Khoa Công nghệ Phần mềm",
          description:
            "Đóng góp tài liệu chuẩn hóa quy trình kiểm thử giao diện và bảo mật liên kết cho nhóm đồ án.",
        },
        {
          id: "ach-long-3",
          title: "Top 5 Thử thách Tối ưu Trải nghiệm Đọc Tài liệu",
          description:
            "Chuyển đổi mẫu tài liệu web sang bản in A4 có lớp văn bản trích xuất được với sai lệch bố cục tối thiểu.",
        },
      ],
      links: [
        {
          id: "link-long-1",
          label: "Kho mã nguồn GitHub chính",
          url: "https://github.com/example-demo/minh-khoi",
        },
        {
          id: "link-long-2",
          label: "Hồ sơ năng lực trực tuyến",
          url: "https://portfolio.example.test/minh-khoi",
        },
        {
          id: "link-long-3",
          label: "Tài liệu nghiên cứu ATS PDF",
          url: "https://docs.example.test/ats-case-study",
        },
      ],
    },
    mustContainTokens: [
      ...mustContainTokens,
      "[DA-01-B1]",
      "[DA-01-B2]",
      "[DA-02-B1]",
      "[DA-03-B1]",
      "[DA-04-B1]",
    ],
    uniqueMarkers: [
      ...uniqueMarkers,
      "[DA-01-B1]",
      "[DA-02-B1]",
      "[DA-03-B1]",
      "[DA-04-B1]",
    ],
    expectedUrls: [
      "https://github.com/example-demo/minh-khoi",
      "https://portfolio.example.test/minh-khoi",
      "https://docs.example.test/ats-case-study",
    ],
  };
}

export const SPIKE_FIXTURES = [
  createEnOnePageFixture(),
  createViAccentedFixture(),
  createViMultiPageLongFixture(),
];

// Khởi tạo alias tương thích để các script kiểm chứng ATS-02/03/04 dùng chung nguồn fixture độc lập.
export const ATS02_TEMPLATE_IDS = [...SPIKE_TEMPLATE_IDS];
export const ATS02_FIXTURES = SPIKE_FIXTURES;
