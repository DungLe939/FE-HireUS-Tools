import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Link from "next/link";
import { describe, expect, it, vi } from "vitest";
import { CvPrintPreview } from "@/features/cv-builder/components/cv-print-preview";
import { CvEditorForm } from "@/features/cv-builder/components/cv-editor-form";
import { CvDocumentText } from "@/features/cv-builder/components/cv-document-text";
import { cvTemplateRegistry } from "@/features/cv-builder/components/cv-template-registry";
import { EngineeringProjectFocusedTemplate } from "@/features/cv-builder/components/templates/engineering-project-focused-template";
import { HarvardClassicTemplate } from "@/features/cv-builder/components/templates/harvard-classic-template";
import { ModernCleanTemplate } from "@/features/cv-builder/components/templates/modern-clean-template";
import { CvDocumentThumbnail } from "@/features/cv-builder/components/cv-document-thumbnail";
import { createDemoCv } from "@/features/cv-builder/data/demo-cv";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import { cvBuilderMessages } from "@/features/cv-builder/i18n/vi";
import {
  appendCvItem,
  createCvItemId,
  removeCvItem,
  updateCvItem,
} from "@/features/cv-builder/lib/cv-document-operations";
import {
  getCvDraftFingerprint,
  isCvDraftDirty,
  registerBeforeUnloadWarning,
} from "@/features/cv-builder/lib/cv-draft-state";
import {
  getCvPreviewContent,
  hasCvDocumentData,
  hasCvPreviewContent,
} from "@/features/cv-builder/lib/cv-document-utils";
import {
  createCvFromStartingPoint,
  resolveCvStartingPointReplacement,
} from "@/features/cv-builder/lib/cv-starting-point";
import {
  getSafeExternalHref,
  validateCvDocument,
} from "@/features/cv-builder/lib/cv-validation";

describe("CV Builder core", () => {
  // Xác nhận CV mới có đủ cấu trúc nhưng không chứa dữ liệu mẫu hoặc dữ liệu người dùng giả.
  it("tạo CV trống với các section và trường cá nhân rỗng", () => {
    const document = createEmptyCv();

    expect(document).toEqual({
      personalInfo: {
        fullName: "",
        headline: "",
        email: "",
        phone: "",
        location: "",
      },
      summary: "",
      education: [],
      experience: [],
      projects: [],
      skills: [],
      links: [],
      achievements: [],
    });
    expect(createEmptyCv()).not.toBe(document);
    expect(createEmptyCv().personalInfo).not.toBe(document.personalInfo);
    const sampleDocument = createDemoCv();
    expect(sampleDocument.personalInfo.fullName).not.toBe("");
    expect(sampleDocument.education).toHaveLength(1);
    expect(sampleDocument.experience).toHaveLength(1);
    expect(sampleDocument.projects.length).toBeGreaterThan(0);
    expect(sampleDocument.skills.length).toBeGreaterThan(0);
    expect(sampleDocument.links).toEqual([]);
    expect(sampleDocument.achievements).toEqual([]);
    expect(sampleDocument.projects[0].description).toContain("\n• ");
  });

  // Giữ nhãn khởi tạo ngắn và đánh dấu rõ CV mẫu là dữ liệu tổng hợp.
  it("hiển thị hai lựa chọn khởi tạo CV bằng nhãn đã chuẩn hóa", () => {
    expect(cvBuilderMessages.startingPoint.emptyName).toBe("CV trống");
    expect(cvBuilderMessages.startingPoint.exampleName).toBe("CV mẫu");
    expect(cvBuilderMessages.startingPoint.exampleDetail).toContain("Dữ liệu tổng hợp");
  });

  // Xác nhận nhận diện cả nội dung đã nhập lẫn mục rỗng được người dùng chủ động thêm.
  it("phân biệt CV trống với bản nháp đã có dữ liệu hoặc mục", () => {
    const emptyDocument = createEmptyCv();
    const documentWithBlankItem = {
      ...emptyDocument,
      education: [
        { id: "education-1", school: "", program: "", period: "", details: "" },
      ],
    };

    expect(hasCvDocumentData(emptyDocument)).toBe(false);
    expect(hasCvDocumentData(createDemoCv())).toBe(true);
    expect(hasCvDocumentData(documentWithBlankItem)).toBe(true);
    expect(
      hasCvDocumentData({
        ...emptyDocument,
        achievements: [{ id: "achievement-1", title: "Kết quả", description: "" }],
      }),
    ).toBe(true);
  });

  // Xác nhận mở CV ví dụ từ bản trống không cần hộp thoại và dùng dữ liệu minh họa riêng.
  it("chọn CV ví dụ trực tiếp khi bản nháp hiện tại còn trống", () => {
    const document = createEmptyCv();
    let confirmationCalls = 0;
    const replacement = resolveCvStartingPointReplacement(
      document,
      "empty",
      "example",
      () => {
        confirmationCalls += 1;
        return false;
      },
    );

    expect(confirmationCalls).toBe(0);
    expect(replacement?.startingPoint).toBe("example");
    expect(replacement?.document.personalInfo.fullName).toBe("Nguyễn Minh An");
    expect(document.personalInfo.fullName).toBe("");
  });

  // Xác nhận hủy hộp thoại không tạo document mới để component giữ nguyên bản nháp.
  it("giữ nguyên CV ví dụ khi người dùng hủy xác nhận thay thế", () => {
    const document = createDemoCv();
    const before = structuredClone(document);
    let confirmationCalls = 0;
    const replacement = resolveCvStartingPointReplacement(
      document,
      "example",
      "empty",
      () => {
        confirmationCalls += 1;
        return false;
      },
    );

    expect(confirmationCalls).toBe(1);
    expect(replacement).toBeNull();
    expect(document).toEqual(before);
  });

  // Xác nhận đồng ý thay thế chỉ tạo nguồn mới sau khi callback xác nhận trả về true.
  it("thay CV ví dụ bằng CV trống sau khi người dùng xác nhận", () => {
    const document = createDemoCv();
    const replacement = resolveCvStartingPointReplacement(
      document,
      "example",
      "empty",
      () => true,
    );

    expect(replacement?.startingPoint).toBe("empty");
    expect(replacement?.document).toEqual(createEmptyCv());
    expect(document.personalInfo.fullName).toBe("Nguyễn Minh An");
  });

  // Xác nhận hủy thao tác làm mới cùng nguồn vẫn giữ nguyên nội dung người dùng đã sửa.
  it("giữ nguyên dữ liệu khi hủy làm mới nguồn đang dùng", () => {
    const document = createDemoCv();
    document.personalInfo.fullName = "Tên đã chỉnh sửa";
    let confirmationCalls = 0;
    const replacement = resolveCvStartingPointReplacement(
      document,
      "example",
      "example",
      () => {
        confirmationCalls += 1;
        return false;
      },
    );

    expect(confirmationCalls).toBe(1);
    expect(replacement).toBeNull();
    expect(document.personalInfo.fullName).toBe("Tên đã chỉnh sửa");
  });

  // Xác nhận làm mới nguồn đang dùng chỉ thay dữ liệu sau khi người dùng đồng ý.
  it("làm mới CV ví dụ sau khi xác nhận thay thế", () => {
    const document = createDemoCv();
    document.personalInfo.fullName = "Tên đã chỉnh sửa";
    const replacement = resolveCvStartingPointReplacement(
      document,
      "example",
      "example",
      () => true,
    );

    expect(replacement?.startingPoint).toBe("example");
    expect(replacement?.document.personalInfo.fullName).toBe("Nguyễn Minh An");
    expect(document.personalInfo.fullName).toBe("Tên đã chỉnh sửa");
  });

  // Xác nhận dữ liệu ví dụ đi qua cùng kiểu CV và hỗ trợ các thao tác sửa/xóa hiện có.
  it("cho phép chỉnh sửa và xóa mục của CV ví dụ mà không đổi dữ liệu mẫu gốc", () => {
    const document = createCvFromStartingPoint("example");
    const before = structuredClone(document);
    const firstProjectId = document.projects[0].id;
    const editedDocument = {
      ...document,
      personalInfo: { ...document.personalInfo, fullName: "Tên người học" },
      projects: removeCvItem(document.projects, firstProjectId),
    };

    expect(editedDocument.personalInfo.fullName).toBe("Tên người học");
    expect(editedDocument.projects).toHaveLength(document.projects.length - 1);
    expect(document).toEqual(before);
  });

  // Xác nhận thêm mục tạo mảng mới và không sửa mảng đầu vào.
  it("thêm mục mà không mutate danh sách nguồn", () => {
    const source = [{ id: "skill-1", name: "React" }];
    const before = structuredClone(source);
    const next = appendCvItem(source, { id: "skill-2", name: "TypeScript" });

    expect(next).toHaveLength(2);
    expect(source).toEqual(before);
    expect(next).not.toBe(source);
  });

  // Xác nhận ID mới riêng biệt để React không nhầm mục sau khi thêm nhiều lần.
  it("tạo ID có tiền tố section và không lặp", () => {
    const firstId = createCvItemId("project");
    const secondId = createCvItemId("project");

    expect(firstId.startsWith("project-")).toBe(true);
    expect(secondId).not.toBe(firstId);
  });

  // Xác nhận sửa mục giữ ID, giữ nguyên mục khác và không mutate dữ liệu nguồn.
  it("cập nhật một item bất biến và giữ ID ổn định", () => {
    const source = [
      { id: "project-1", name: "HireUS", description: "Bản cũ" },
      { id: "project-2", name: "Portfolio", description: "Giữ nguyên" },
    ];
    const before = structuredClone(source);
    const next = updateCvItem(source, "project-1", { description: "Bản mới" });

    expect(next[0]).toEqual({
      id: "project-1",
      name: "HireUS",
      description: "Bản mới",
    });
    expect(next[0].id).toBe(source[0].id);
    expect(next[1]).toBe(source[1]);
    expect(source).toEqual(before);
    expect(next).not.toBe(source);
  });

  // Xác nhận xóa tạo danh sách mới và không làm đổi các phần tử còn lại.
  it("xóa đúng item mà không mutate danh sách nguồn", () => {
    const source = [
      { id: "education-1", school: "UIT" },
      { id: "education-2", school: "HCMUS" },
    ];
    const before = structuredClone(source);
    const next = removeCvItem(source, "education-1");

    expect(next).toEqual([{ id: "education-2", school: "HCMUS" }]);
    expect(source).toEqual(before);
    expect(next).not.toBe(source);
  });

  // Xác nhận họ tên là trường bắt buộc duy nhất theo quyết định đã chốt.
  it("báo lỗi khi họ tên trống và xóa lỗi khi có họ tên", () => {
    const document = createEmptyCv();

    expect(validateCvDocument(document)).toHaveProperty("fullName");
    document.personalInfo.fullName = "Nguyễn An";
    expect(validateCvDocument(document)).not.toHaveProperty("fullName");
    expect(validateCvDocument(createEmptyCv())).toEqual({
      fullName: expect.any(String),
    });
  });

  // Xác nhận email chỉ bị báo lỗi khi người dùng đã nhập nhưng sai định dạng.
  it("chấp nhận email rỗng và báo lỗi email không hợp lệ", () => {
    const document = createEmptyCv();
    document.personalInfo.fullName = "Nguyễn An";

    expect(validateCvDocument(document)).not.toHaveProperty("email");
    document.personalInfo.email = "khong-phai-email";
    expect(validateCvDocument(document)).toHaveProperty("email");
    document.personalInfo.email = "an@example.com";
    expect(validateCvDocument(document)).not.toHaveProperty("email");
  });

  // Xác nhận URL sai hoặc không an toàn bị báo lỗi, URL HTTPS hợp lệ được giữ lại.
  it("kiểm tra URL đã nhập và chỉ trả về liên kết HTTP hoặc HTTPS an toàn", () => {
    const document = createEmptyCv();
    document.personalInfo.fullName = "Nguyễn An";
    document.links = [
      { id: "link-1", label: "Trang cá nhân", url: "javascript:alert(1)" },
    ];

    expect(validateCvDocument(document)).toHaveProperty("linkUrl:link-1");
    expect(getSafeExternalHref("javascript:alert(1)")).toBeNull();
    expect(getSafeExternalHref("https://example.com")).toBe("https://example.com/");

    document.links[0].url = "https://example.com";
    expect(validateCvDocument(document)).not.toHaveProperty("linkUrl:link-1");
  });

  // Xác nhận helper bỏ section rỗng, giữ mục có nội dung và không sửa CV gốc.
  it("lọc đúng dữ liệu preview nhưng giữ nguyên nội dung hợp lệ", () => {
    const document = createEmptyCv();
    document.personalInfo.phone = "0900 123 456";
    document.education = [
      { id: "education-empty", school: "  ", program: "", period: "", details: "" },
      { id: "education-real", school: "", program: "Công nghệ thông tin", period: "2024–2028", details: "" },
    ];
    document.projects = [
      { id: "project-empty", name: "", technologies: " ", description: "" },
      { id: "project-real", name: "", technologies: "React", description: "Ứng dụng học tập" },
    ];
    document.skills = [
      { id: "skill-empty", name: " " },
      { id: "skill-real", name: "TypeScript" },
    ];
    document.links = [{ id: "link-empty", label: "", url: "" }];
    document.achievements = [
      { id: "achievement-empty", title: " ", description: "" },
      { id: "achievement-real", title: "Giải thưởng học thuật", description: "Đạt giải cấp trường." },
    ];
    const before = structuredClone(document);

    const preview = getCvPreviewContent(document);

    expect(preview.contacts).toEqual([{ id: "phone", value: "0900 123 456" }]);
    expect(preview.education.map((item) => item.id)).toEqual(["education-real"]);
    expect(preview.projects).toEqual([document.projects[1]]);
    expect(preview.projects[0].name).toBe("");
    expect(preview.skills.map((item) => item.name)).toEqual(["TypeScript"]);
    expect(preview.links).toEqual([]);
    expect(preview.achievements.map((item) => item.id)).toEqual(["achievement-real"]);
    expect(document).toEqual(before);
  });

  // Xác nhận Print Preview chỉ chặn bản nháp thật sự rỗng, không đặt thêm trường bắt buộc.
  it("nhận diện nội dung preview ngoài họ tên", () => {
    const document = createEmptyCv();

    expect(hasCvPreviewContent(document)).toBe(false);
    document.summary = "Tóm tắt kinh nghiệm học tập";
    expect(hasCvPreviewContent(document)).toBe(true);
    document.summary = "";
    document.education = [
      { id: "education-1", school: "UIT", program: "CNTT", period: "2024–2028", details: "" },
    ];
    expect(hasCvPreviewContent(document)).toBe(true);
  });

  // Thành tựu là nội dung hợp lệ để Print Preview và khả năng xuất PDF không coi CV rỗng.
  it("nhận diện CV chỉ có thành tựu là có nội dung preview", () => {
    const document = createEmptyCv();
    document.achievements = [
      { id: "achievement-1", title: "Đạt giải học thuật", description: "Đạt giải cấp trường." },
    ];

    expect(hasCvDocumentData(document)).toBe(true);
    expect(hasCvPreviewContent(document)).toBe(true);
  });

  // Xác nhận Modern Clean không tự điền tên giả nhưng vẫn render công nghệ và mô tả thật.
  it("không render placeholder dự án trong Modern Clean khi thiếu tên", () => {
    const document = createEmptyCv();
    document.personalInfo.fullName = "Nguyễn An";
    document.projects = [
      { id: "project-1", name: "", technologies: "React", description: "Ứng dụng học tập" },
    ];
    const html = renderToStaticMarkup(
      createElement(ModernCleanTemplate, { document }),
    );

    expect(html).not.toContain(">Dự án</h5>");
    expect(html).toContain("React");
    expect(html).toContain("Ứng dụng học tập");
  });

  // Xác nhận Engineering Project-Focused áp dụng cùng quy tắc và vẫn giữ nội dung thật.
  it("không render placeholder dự án trong Engineering khi thiếu tên", () => {
    const document = createEmptyCv();
    document.personalInfo.fullName = "Nguyễn An";
    document.projects = [
      { id: "project-1", name: "", technologies: "Node.js", description: "Dịch vụ quản lý" },
    ];
    const html = renderToStaticMarkup(
      createElement(EngineeringProjectFocusedTemplate, { document }),
    );

    expect(html).not.toContain(">Dự án</h5>");
    expect(html).toContain("Node.js");
    expect(html).toContain("Dịch vụ quản lý");
  });

  // Xác nhận placeholder họ tên chỉ hướng dẫn nhập liệu, không nằm trong HTML của CV render.
  it.each([
    ["Modern Clean", ModernCleanTemplate],
    ["Engineering Project-Focused", EngineeringProjectFocusedTemplate],
    ["Harvard Classic", HarvardClassicTemplate],
  ] as const)("không render fallback họ tên trong %s khi trường còn trống", (_name, Template) => {
    const document = createEmptyCv();
    const html = renderToStaticMarkup(createElement(Template, { document }));

    expect(html).not.toContain("Họ tên của bạn");
  });

  // Xác nhận mọi template chỉ render thành tựu có nội dung; bản sao không mutate CV nguồn.
  it.each([
    ["Modern Clean", ModernCleanTemplate],
    ["Engineering Project-Focused", EngineeringProjectFocusedTemplate],
    ["Harvard Classic", HarvardClassicTemplate],
  ] as const)("render thành tựu và ẩn mục rỗng trong %s", (_templateName, Template) => {
    const document = createEmptyCv();
    document.personalInfo.fullName = "Nguyễn An";
    document.achievements = [
      { id: "achievement-empty", title: " ", description: "" },
      {
        id: "achievement-real",
        title: "Tối ưu hiệu năng giao diện",
        description: "Giảm thời gian tải và cải thiện khả năng tương tác.",
      },
    ];
    const html = renderToStaticMarkup(createElement(Template, { document }));

    expect(html).toContain("Thành tựu");
    expect(html).toContain("Tối ưu hiệu năng giao diện");
    expect(html).toContain("Giảm thời gian tải và cải thiện khả năng tương tác.");
    expect(html).not.toContain("achievement-empty");
  });

  // Mẫu giữ thứ tự nội dung nghiệp vụ riêng khi cùng một CvDocument được render.
  it.each([
    ["Modern Professional", ModernCleanTemplate, ["ORDER_SUMMARY", "ORDER_EXPERIENCE", "ORDER_EDUCATION", "ORDER_PROJECT", "ORDER_SKILL", "ORDER_ACHIEVEMENT", "ORDER_LINK"]],
    ["Engineering & Projects", EngineeringProjectFocusedTemplate, ["ORDER_SUMMARY", "ORDER_SKILL", "ORDER_PROJECT", "ORDER_EXPERIENCE", "ORDER_EDUCATION", "ORDER_ACHIEVEMENT", "ORDER_LINK"]],
    ["Classic Professional", HarvardClassicTemplate, ["ORDER_SUMMARY", "ORDER_EDUCATION", "ORDER_EXPERIENCE", "ORDER_PROJECT", "ORDER_SKILL", "ORDER_ACHIEVEMENT", "ORDER_LINK"]],
  ] as const)("render section theo đúng thứ tự trong %s", (_name, Template, expectedOrder) => {
    const document = createEmptyCv();
    document.summary = "ORDER_SUMMARY";
    document.education = [
      { id: "education-order", school: "", program: "ORDER_EDUCATION", period: "", details: "" },
    ];
    document.experience = [
      { id: "experience-order", organization: "", role: "ORDER_EXPERIENCE", period: "", description: "" },
    ];
    document.projects = [
      { id: "project-order", name: "ORDER_PROJECT", technologies: "", description: "" },
    ];
    document.skills = [{ id: "skill-order", name: "ORDER_SKILL" }];
    document.achievements = [
      { id: "achievement-order", title: "ORDER_ACHIEVEMENT", description: "" },
    ];
    document.links = [
      { id: "link-order", label: "ORDER_LINK", url: "https://example.com" },
    ];
    const html = renderToStaticMarkup(createElement(Template, { document }));
    const markerPositions = expectedOrder.map((marker) => html.indexOf(marker));

    expect(markerPositions.every((position, index) =>
      position >= 0 && (index === 0 || position > markerPositions[index - 1]),
    )).toBe(true);
  });

  // Bảo đảm Dashboard chỉ còn một anchor, còn Live Preview và Print Preview giữ link để xuất PDF.
  it.each([
    ["modern-clean", ModernCleanTemplate],
    ["engineering-project-focused", EngineeringProjectFocusedTemplate],
    ["harvard-classic", HarvardClassicTemplate],
  ] as const)("không tạo anchor lồng trong thumbnail của mẫu %s", (selectedTemplate, Template) => {
    // Tạo liên kết kiểm thử riêng; CV mẫu thật không chứa địa chỉ giả nhìn như hồ sơ thật.
    const document = createDemoCv();
    document.links = [
      { id: "link-portfolio-test", label: "Portfolio", url: "https://portfolio.example.com" },
      { id: "link-github-test", label: "GitHub", url: "https://github.example.com" },
    ];
    document.achievements = [
      {
        id: "achievement-print-test",
        title: "Đạt giải cuộc thi lập trình",
        description: "Hoàn thành bài thi cùng nhóm và đạt giải.",
      },
    ];
    const record = {
      id: `cv-${selectedTemplate}`,
      name: "CV thử nghiệm",
      document,
      selectedTemplate,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const dashboardCardHtml = renderToStaticMarkup(
      createElement(
        Link,
        { href: `/cv-builder/${record.id}` },
        createElement(CvDocumentThumbnail, { record }),
      ),
    );
    const livePreviewHtml = renderToStaticMarkup(
      createElement(Template, { document: record.document }),
    );
    const printPreviewHtml = renderToStaticMarkup(
      createElement(CvPrintPreview, {
        cvDocument: record.document,
        selectedTemplate,
        validationErrors: {},
        onBackToEditor: vi.fn(),
      }),
    );

    expect(dashboardCardHtml.match(/<a\b/g)).toHaveLength(1);
    expect(dashboardCardHtml).toContain(`href="/cv-builder/${record.id}"`);
    expect(dashboardCardHtml).toContain("Portfolio");
    expect(dashboardCardHtml).toContain("GitHub");
    expect(dashboardCardHtml).toContain("minh.an@example.com");
    expect(dashboardCardHtml).toContain("Đạt giải cuộc thi lập trình");
    expect(dashboardCardHtml).not.toContain("mailto:");
    expect(dashboardCardHtml).not.toContain("href=\"https://portfolio.example.com\"");
    expect(dashboardCardHtml).not.toContain("href=\"https://github.example.com\"");
    expect(livePreviewHtml).toContain("href=\"https://portfolio.example.com/\"");
    expect(livePreviewHtml).toContain("href=\"https://github.example.com/\"");
    expect(livePreviewHtml).toContain("Đạt giải cuộc thi lập trình");
    // Kiểm tra preview dùng dialog modal toàn màn hình và khởi động ở Fit Page.
    expect(printPreviewHtml).toContain("<dialog");
    expect(printPreviewHtml).toContain('aria-modal="true"');
    expect(printPreviewHtml).toContain('aria-label="Vừa trang" aria-pressed="true"');
    expect(printPreviewHtml).toContain("href=\"https://portfolio.example.com/\"");
    expect(printPreviewHtml).toContain("href=\"https://github.example.com/\"");
    expect(printPreviewHtml).toContain("Đạt giải cuộc thi lập trình");
  });

  // Xác nhận registry gọi đủ ba renderer mà không làm đổi dữ liệu CV khi chọn mẫu khác.
  it("đăng ký ba template và giữ nguyên CvDocument khi chuyển đổi", () => {
    const document = createDemoCv();
    const before = structuredClone(document);

    for (const template of Object.values(cvTemplateRegistry)) {
      renderToStaticMarkup(createElement(template.Component, { document }));
    }

    expect(document).toEqual(before);
    expect(Object.keys(cvTemplateRegistry)).toEqual([
      "modern-clean",
      "engineering-project-focused",
      "harvard-classic",
    ]);
  });

  // Dấu đầu dòng được đổi thành danh sách HTML và newline văn bản thường vẫn được giữ nguyên.
  it("render mô tả nhiều dòng và bullet không lặp dấu đầu dòng", () => {
    const html = renderToStaticMarkup(
      createElement(CvDocumentText, {
        text: "Mở đầu\n• Xây dựng biểu mẫu\n- Kiểm tra trạng thái lỗi\n\nKết luận",
      }),
    );

    expect(html).toContain("<p class=");
    expect(html).toContain("<ul class=");
    expect(html).toContain("<li>Xây dựng biểu mẫu</li>");
    expect(html).toContain("<li>Kiểm tra trạng thái lỗi</li>");
    expect(html).not.toContain("<li>•");
    expect(html).toContain("Mở đầu");
    expect(html).toContain("Kết luận");
  });

  // Nhãn form vẫn gắn đúng input nhưng không hiện dòng trợ giúp nhiều dòng đã bỏ khỏi UI.
  it("render cấu trúc form có label và placeholder mà không có trợ giúp nhiều dòng", () => {
    const html = renderToStaticMarkup(
      createElement(CvEditorForm, {
        document: createEmptyCv(),
        selectedTemplate: "modern-clean",
        errors: {},
        touchedFields: [],
        onChange: vi.fn(),
        onFieldBlur: vi.fn(),
        achievementStorageEnabled: false,
        scopeKey: "new",
      }),
    );

    expect(html).toContain('for="cv-full-name"');
    expect(html).toContain('placeholder="Nguyễn Minh Anh"');
    expect(html).toContain("Nhập từ GitHub");
    expect(html).toContain('aria-describedby="cv-headline-help"');
    expect(html).not.toContain("mỗi dòng bắt đầu bằng •, - hoặc *");
  });

  // Hướng dẫn tóm tắt thay theo template và luôn được phát ra như nội dung không bắt buộc.
  it.each([
    ["modern-clean", "Tóm tắt chuyên môn (không bắt buộc)"],
    ["engineering-project-focused", "Tóm tắt kỹ thuật (không bắt buộc)"],
    ["harvard-classic", "Tóm tắt hoặc mục tiêu nghề nghiệp (không bắt buộc)"],
  ] as const)("hiển thị hướng dẫn summary phù hợp cho template %s", (selectedTemplate, label) => {
    const html = renderToStaticMarkup(
      createElement(CvEditorForm, {
        document: createEmptyCv(),
        selectedTemplate,
        errors: {},
        touchedFields: [],
        onChange: vi.fn(),
        onFieldBlur: vi.fn(),
        achievementStorageEnabled: false,
        scopeKey: "new",
      }),
    );

    expect(html).toContain(label);
    expect(html).toContain('aria-describedby="cv-summary-help"');
    expect(html).toContain(
      cvBuilderMessages.editor.fields.summaryHelpByTemplate[selectedTemplate],
    );
  });

  // Xác nhận bản nháp chỉ dirty khi nội dung hoặc template khác mốc ban đầu.
  it("nhận biết chỉnh sửa, đổi template và trạng thái đã quay lại ban đầu", () => {
    const document = createEmptyCv();
    const initialFingerprint = getCvDraftFingerprint(document, "modern-clean");
    const editedDocument = {
      ...document,
      personalInfo: { ...document.personalInfo, fullName: "Nguyễn An" },
    };

    expect(isCvDraftDirty(initialFingerprint, document, "modern-clean")).toBe(false);
    expect(isCvDraftDirty(initialFingerprint, editedDocument, "modern-clean")).toBe(true);
    expect(isCvDraftDirty(initialFingerprint, document, "engineering-project-focused")).toBe(true);
    expect(isCvDraftDirty(initialFingerprint, document, "modern-clean")).toBe(false);
  });

  // Xác nhận nội dung snapshot thành tựu tham gia fingerprint và làm CV dirty khi được thêm vào.
  it("đánh dấu CV dirty khi thêm thành tựu", () => {
    const document = createEmptyCv();
    const initialFingerprint = getCvDraftFingerprint(document, "modern-clean");
    const updatedDocument = {
      ...document,
      achievements: [{ id: "achievement-1", title: "Kết quả", description: "Đóng góp" }],
    };

    expect(isCvDraftDirty(initialFingerprint, updatedDocument, "modern-clean")).toBe(true);
  });

  // Xác nhận beforeunload chỉ ngăn rời trang khi dirty và cleanup gỡ đúng listener.
  it("đăng ký cảnh báo rời trang khi dirty và gỡ listener sau cleanup", () => {
    const target = new EventTarget() as unknown as Window;
    const cleanup = registerBeforeUnloadWarning(target, true);
    const pendingNavigation = new Event("beforeunload", { cancelable: true });

    target.dispatchEvent(pendingNavigation);
    expect(pendingNavigation.defaultPrevented).toBe(true);

    cleanup();
    const afterCleanup = new Event("beforeunload", { cancelable: true });
    target.dispatchEvent(afterCleanup);
    expect(afterCleanup.defaultPrevented).toBe(false);
  });

  // Xác nhận trạng thái sạch không đăng ký cảnh báo trình duyệt.
  it("không chặn rời trang khi CV chưa thay đổi", () => {
    const target = new EventTarget() as unknown as Window;
    const cleanup = registerBeforeUnloadWarning(target, false);
    const navigation = new Event("beforeunload", { cancelable: true });

    target.dispatchEvent(navigation);
    expect(navigation.defaultPrevented).toBe(false);
    cleanup();
  });
});
