import { describe, expect, it } from "vitest";
import { createDemoCv } from "@/features/cv-builder/data/demo-cv";
import { createEmptyCv } from "@/features/cv-builder/data/empty-cv";
import {
  appendCvAiInlineSuggestion,
  applyCvAiSuggestion,
  createCvAiGeneralAdviceRequest,
  getCvAiSuggestionTarget,
  getCvAiTargetSnapshot,
  getCvAiTargetSnapshots,
  normalizeCvAiGeneralAdviceResponse,
  routeCvAiPrompt,
  resolveCvAiPromptTargets,
  updateCvAiInlineSuggestion,
} from "@/features/cv-builder/lib/cv-ai-assistant";
import {
  CvAiAssistantController,
  type CvAiAssistantState,
} from "@/features/cv-builder/lib/cv-ai-assistant-controller";
import type { CvAiAssistantAdapter } from "@/features/cv-builder/lib/cv-ai-assistant-adapter";
import { unavailableCvAiAssistantAdapter } from "@/features/cv-builder/lib/cv-ai-assistant-adapter";
import { getCvDraftFingerprint, isCvDraftDirty } from "@/features/cv-builder/lib/cv-draft-state";
import type { CvDocument } from "@/features/cv-builder/types/cv-document";

/** Tạo promise có thể điều khiển để kiểm tra phản hồi bất đồng bộ mà không chờ tùy tiện. */
function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
}

/** Tạo controller với document có thể thay thế và ghi lại các trạng thái được công bố. */
function createHarness(
  adapter: CvAiAssistantAdapter,
  initialDocument = createDemoCv(),
) {
  let document = initialDocument;
  const states: CvAiAssistantState[] = [];
  const controller = new CvAiAssistantController(
    adapter,
    () => document,
    (state) => states.push(state),
  );

  return {
    controller,
    states,
    getDocument: () => document,
    setDocument: (next: CvDocument) => {
      document = next;
    },
  };
}

/** Tạo response có target cụ thể để các test không vô tình chấp nhận text không định tuyến. */
function createAssistantResponse(
  ref: Parameters<typeof getCvAiSuggestionTarget>[0],
  message: string,
  replacementText?: string,
) {
  const target = getCvAiSuggestionTarget(ref);
  return {
    message,
    suggestions: replacementText
      ? [{ id: `test-${target.section}-${target.itemId ?? "summary"}`, target, replacementText }]
      : [],
  };
}

describe("SeekerBot và trợ lý STAR", () => {
  // Xác nhận context chỉ gồm các mục được hỗ trợ và không chứa thông tin cá nhân.
  it("espone le sezioni SeekerBot e solo esperienza e progetti per STAR senza dati personali", () => {
    const document = createDemoCv();
    const guidanceTargets = getCvAiTargetSnapshots(document, "guidance");
    const starTargets = getCvAiTargetSnapshots(document, "star");
    const serializedContext = JSON.stringify(guidanceTargets.map((target) => target.context));

    expect(guidanceTargets.some((target) => target.ref.type === "summary")).toBe(true);
    expect(guidanceTargets.some((target) => target.ref.type === "education")).toBe(true);
    expect(guidanceTargets.some((target) => target.ref.type === "skill")).toBe(true);
    expect(
      guidanceTargets.every((target) =>
        ["summary", "education", "experience", "project", "skill"].includes(
          target.ref.type,
        ),
      ),
    ).toBe(true);
    expect(starTargets.every((target) => ["experience", "project"].includes(target.ref.type))).toBe(true);
    expect(serializedContext).not.toContain(document.personalInfo.fullName);
    expect(serializedContext).not.toContain(document.personalInfo.email);
  });

  // Prompt chỉ xác định chế độ; ID mục do người dùng chọn xác định field được gửi.
  it("usa il target selezionato e non deduce il campo dal testo libero", () => {
    const document = createDemoCv();
    const selectedProject = document.projects[0];
    const projectRoute = routeCvAiPrompt(
      document,
      "Migliora la descrizione di un altro progetto.",
      { type: "project", id: selectedProject.id },
    );
    const starRoute = routeCvAiPrompt(
      document,
      "Riscrivi l'esperienza secondo la struttura STAR.",
      { type: "experience", id: document.experience[0].id },
    );
    const invalidStarRoute = routeCvAiPrompt(
      document,
      "Viết lại phần giới thiệu theo STAR.",
      { type: "summary" },
    );
    const defaultRoute = routeCvAiPrompt(
      document,
      "Rendi il testo più sintetico.",
      { type: "summary" },
    );

    expect(projectRoute).toMatchObject({
      status: "ready",
      mode: "guidance",
      target: { ref: { type: "project", id: selectedProject.id } },
    });
    expect(starRoute).toMatchObject({
      status: "ready",
      mode: "star",
      target: { ref: { type: "experience", id: "experience-demo-1" } },
    });
    expect(invalidStarRoute).toEqual({ status: "star-target-required" });
    expect(defaultRoute).toMatchObject({
      status: "ready",
      mode: "guidance",
      target: { ref: { type: "summary" } },
    });
    expect(routeCvAiPrompt(document, "Cải thiện nội dung CV")).toEqual({
      status: "target-required",
    });
  });

  // Không định tuyến request về section rỗng và không tạo nội dung mẫu thay người dùng.
  it("báo thiếu nội dung khi chưa có section được hỗ trợ", () => {
    expect(
      routeCvAiPrompt(createEmptyCv(), "Cải thiện CV", { type: "summary" }),
    ).toEqual({
      status: "missing-content",
    });
  });

  // Chỉ định tuyến khi section hoặc tên mục cụ thể có thể được tìm thấy trong prompt.
  it("tự ánh xạ prompt rõ ràng tới đúng field và giữ được yêu cầu nhiều section", () => {
    const document = createDemoCv();
    const summary = resolveCvAiPromptTargets(document, "Cải thiện phần giới thiệu của tôi.");
    const project = document.projects[0];
    const namedProject = resolveCvAiPromptTargets(
      document,
      `Viết lại mô tả dự án ${project.name} theo phong cách chuyên nghiệp.`,
    );
    const multiple = resolveCvAiPromptTargets(
      document,
      "Cải thiện phần giới thiệu và các dự án trong CV.",
    );

    expect(summary).toMatchObject({
      status: "ready",
      targets: [{ ref: { type: "summary" } }],
    });
    expect(namedProject).toMatchObject({
      status: "ready",
      targets: [{ ref: { type: "project", id: project.id } }],
    });
    expect(multiple.status).toBe("ready");
    if (multiple.status === "ready") {
      expect(multiple.targets.some((target) => target.ref.type === "summary")).toBe(true);
      expect(multiple.targets.some((target) => target.ref.type === "project")).toBe(true);
    }
  });

  // Prompt chung hoặc thiếu dấu hiệu mục tiêu không được gửi lên contract với target bịa đặt.
  it("phân biệt tư vấn tổng thể, yêu cầu mơ hồ và yêu cầu STAR thiếu field", () => {
    const document = createDemoCv();

    expect(resolveCvAiPromptTargets(document, "Đề xuất cách cải thiện toàn bộ CV.").status).toBe(
      "general",
    );
    expect(resolveCvAiPromptTargets(document, "Tập trung làm nội dung rõ ràng hơn.").status).toBe(
      "unclear",
    );
    expect(resolveCvAiPromptTargets(document, "Giúp tôi trình bày theo STAR.").status).toBe(
      "star-target-required",
    );
  });

  // Tổng quan gửi đúng nội dung nghề nghiệp, không có target giả hoặc thông tin liên hệ.
  it("tạo request tư vấn chung có giới hạn và không chứa personalInfo", () => {
    const document = createDemoCv();
    const request = createCvAiGeneralAdviceRequest(
      document,
      "  Nhận xét chung về CV của tôi.  ",
    );
    const overview = request?.context.cvOverview ?? "";

    expect(request).toMatchObject({
      targetType: "general",
      target: null,
      prompt: "Nhận xét chung về CV của tôi.",
    });
    expect(overview.length).toBeLessThanOrEqual(7000);
    expect(overview).toContain(document.summary);
    expect(overview).not.toContain(document.personalInfo.fullName);
    expect(overview).not.toContain(document.personalInfo.email);
    expect(overview).not.toContain(document.personalInfo.phone);
    expect(createCvAiGeneralAdviceRequest(createEmptyCv(), "Nhận xét chung")).toBeNull();
  });

  // Tư vấn chung chỉ nhận message và mảng rỗng; không cho lời khuyên thành replacement.
  it("chấp nhận general response chỉ có message và suggestions rỗng", () => {
    expect(
      normalizeCvAiGeneralAdviceResponse({
        message: "CV có cấu trúc rõ.",
        suggestions: [],
      }),
    ).toEqual({ message: "CV có cấu trúc rõ.", suggestions: [] });
    expect(
      normalizeCvAiGeneralAdviceResponse({
        message: "Có nhận xét.",
        suggestions: [{ replacementText: "Nội dung thay thế" }],
      }),
    ).toBeNull();
  });

  // Không tạo một lô request lớn hơn rate limit tối đa của contract SeekerBot hiện tại.
  it("yêu cầu thu hẹp section khi số mục vượt giới hạn request của API", () => {
    const document = createDemoCv();
    const baseSkill = document.skills[0];
    const expandedDocument = {
      ...document,
      skills: Array.from({ length: 6 }, (_, index) => ({
        ...baseSkill,
        id: `skill-${index + 1}`,
        name: `Kỹ năng ${index + 1}`,
      })),
    };

    expect(resolveCvAiPromptTargets(expandedDocument, "Cải thiện kỹ năng.")).toMatchObject({
      status: "too-many-targets",
      limit: 5,
    });
  });

  // Nhiều pending suggestion vẫn tồn tại độc lập và thao tác sửa một mục không chạm mục còn lại.
  it("giữ nhiều inline suggestions và chỉ cập nhật đề xuất theo ID", () => {
    const document = createDemoCv();
    const firstTarget = getCvAiTargetSnapshot(document, "guidance", { type: "summary" })!;
    const secondTarget = getCvAiTargetSnapshot(document, "guidance", {
      type: "project",
      id: document.projects[0].id,
    })!;
    const first = {
      id: "new:empty:1",
      scopeKey: "new:empty",
      mode: "guidance" as const,
      target: firstTarget,
      replacementText: "Tóm tắt mới",
      editedText: "Tóm tắt mới",
      status: "pending" as const,
    };
    const second = {
      ...first,
      id: "new:empty:2",
      target: secondTarget,
      replacementText: "Mô tả dự án mới",
      editedText: "Mô tả dự án mới",
    };
    const withBoth = appendCvAiInlineSuggestion(
      appendCvAiInlineSuggestion([], first),
      second,
    );
    const duplicateAppend = appendCvAiInlineSuggestion(withBoth, {
      ...second,
      editedText: "Nội dung không được ghi đè",
    });
    const editedFirst = updateCvAiInlineSuggestion(withBoth, first.id, {
      editedText: "Tóm tắt đã chỉnh",
    });

    expect(editedFirst).toHaveLength(2);
    expect(editedFirst[0].editedText).toBe("Tóm tắt đã chỉnh");
    expect(editedFirst[1]).toEqual(second);
    expect(duplicateAppend).toEqual(withBoth);
  });

  // Ngăn gửi khi trường có thể chỉnh sửa đang rỗng, giữ nguyên CvDocument.
  it("báo thiếu nội dung và không gọi adapter cho mục rỗng", async () => {
    let calls = 0;
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        calls += 1;
        return {};
      },
    };
    const harness = createHarness(adapter, createEmptyCv());

    await harness.controller.request("guidance", { type: "summary" });

    expect(calls).toBe(0);
    expect(harness.states.at(-1)?.status).toBe("missing-content");
    expect(harness.getDocument()).toEqual(createEmptyCv());
  });

  // ID không tồn tại trong document hiện tại phải dừng trước khi gọi adapter hoặc Backend.
  it("không gửi request cho itemId không tồn tại", async () => {
    const document = createDemoCv();
    let calls = 0;
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        calls += 1;
        return {};
      },
    };
    const harness = createHarness(adapter, document);

    await harness.controller.request("guidance", {
      type: "project",
      id: "missing-project-id",
    });

    expect(calls).toBe(0);
    expect(harness.states.at(-1)).toMatchObject({
      status: "stale",
      reason: "target-deleted",
    });
    expect(harness.getDocument()).toEqual(document);
  });

  // Kiểm tra adapter nhận đúng một mục và controller chuyển qua loading rồi result đã chuẩn hóa.
  it("tạo request hợp lệ cho một mục rồi công bố phản hồi đã kiểm tra", async () => {
    const document = createDemoCv();
    const target = document.projects[0];
    const captured: unknown[] = [];
    const adapter: CvAiAssistantAdapter = {
      async suggest(request, signal) {
        captured.push({ request, aborted: signal.aborted });
        return createAssistantResponse(
          { type: "project", id: target.id },
          "Nêu rõ vai trò của bạn.",
          "Đã chỉnh sửa đề xuất.",
        );
      },
    };
    const harness = createHarness(adapter, document);

    await harness.controller.request("guidance", { type: "project", id: target.id });

    expect(harness.states.map((state) => state.status)).toEqual(["loading", "result"]);
    expect(captured).toEqual([
      {
        request: {
          mode: "guidance",
          targetType: "project",
          target: {
            section: "project",
            itemId: target.id,
            field: "description",
          },
          context: {
            name: target.name,
            technologies: target.technologies,
            description: target.description,
          },
        },
        aborted: false,
      },
    ]);
  });

  // Không cho phép phản hồi sai cấu trúc trở thành văn bản có thể áp dụng.
  it("báo lỗi phản hồi sai cấu trúc và không sửa CV", async () => {
    const document = createDemoCv();
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        return { message: "", suggestions: [] };
      },
    };
    const harness = createHarness(adapter, document);

    await harness.controller.request("guidance", {
      type: "experience",
      id: document.experience[0].id,
    });

    expect(harness.states.at(-1)).toMatchObject({
      status: "error",
      reason: "invalid-response",
    });
    expect(harness.getDocument()).toEqual(document);
  });

  // Message có thể giải thích dài nhưng không được dùng làm replacement khi suggestions rỗng.
  it("giữ tư vấn trong message và chấp nhận response không có suggestion", async () => {
    const document = createDemoCv();
    const responseText = "Đây là nhận xét dài về nội dung hiện tại và thông tin cần xác minh.";
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        return { message: responseText, suggestions: [] };
      },
    };
    const harness = createHarness(adapter, document);

    await harness.controller.request("guidance", { type: "summary" });

    expect(harness.states.at(-1)).toMatchObject({
      status: "result",
      response: { message: responseText, suggestions: [] },
      editedText: "",
    });
    expect(harness.getDocument()).toEqual(document);
  });

  // Response của model phải chỉ đúng item đã gửi, kể cả khi section và field hợp lệ.
  it("từ chối suggestion có ID khác với target đang được xem xét", async () => {
    const document = createDemoCv();
    const selectedProject = document.projects[0];
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        return {
          message: "Có đề xuất.",
          suggestions: [
            {
              id: "other-project-suggestion",
              target: {
                section: "project",
                itemId: "another-project-id",
                field: "description",
              },
              replacementText: "Nội dung không được ghi vào dự án đang chọn.",
            },
          ],
        };
      },
    };
    const harness = createHarness(adapter, document);

    await harness.controller.request("guidance", {
      type: "project",
      id: selectedProject.id,
    });

    expect(harness.states.at(-1)).toMatchObject({
      status: "error",
      reason: "invalid-response",
    });
    expect(harness.getDocument()).toEqual(document);
  });

  // Cho phép thử lại request lỗi và chỉ chuyển sang result sau phản hồi hợp lệ.
  it("thử lại sau lỗi request và nhận kết quả hợp lệ", async () => {
    let calls = 0;
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        calls += 1;
        if (calls === 1) {
          throw new Error("Lỗi kết nối thử nghiệm");
        }
        return createAssistantResponse(
          { type: "project", id: document.projects[0].id },
          "Gợi ý sau khi thử lại",
          "Bản sửa",
        );
      },
    };
    const document = createDemoCv();
    const harness = createHarness(adapter, document);
    const target = { type: "project" as const, id: document.projects[0].id };

    await harness.controller.request("guidance", target);
    expect(harness.states.at(-1)).toMatchObject({ status: "error", reason: "request-failed" });
    await harness.controller.request("guidance", target);

    expect(calls).toBe(2);
    expect(harness.states.at(-1)).toMatchObject({
      status: "result",
      response: { message: "Gợi ý sau khi thử lại" },
    });
  });

  // Adapter sản phẩm hiện báo chưa có Backend, không trả nội dung AI mẫu và không mutate CV.
  it("hiển thị unavailable thật từ adapter mặc định mà không gửi mạng hoặc đổi CV", async () => {
    const document = createDemoCv();
    const harness = createHarness(unavailableCvAiAssistantAdapter, document);

    await harness.controller.request("star", {
      type: "project",
      id: document.projects[0].id,
    });

    expect(harness.states.at(-1)).toMatchObject({
      status: "unavailable",
      message: expect.stringContaining("chưa được gửi khỏi trình duyệt"),
    });
    expect(harness.getDocument()).toEqual(document);
  });

  // Việc nhập, bỏ và chỉ lưu bản nháp đề xuất không thay đổi CvDocument cho đến khi gọi apply.
  it("giữ đề xuất riêng, đánh dấu dirty chỉ sau khi người dùng xác nhận apply", () => {
    const document = createDemoCv();
    const target = getCvAiTargetSnapshot(document, "star", {
      type: "experience",
      id: document.experience[0].id,
    });
    expect(target).not.toBeNull();
    const initialFingerprint = getCvDraftFingerprint(document, "modern-clean");

    const result = applyCvAiSuggestion(
      document,
      "star",
      target!.ref,
      target!.fingerprint,
      "Mô tả đã được người dùng duyệt.",
    );

    expect(isCvDraftDirty(initialFingerprint, document, "modern-clean")).toBe(false);
    expect(result.status).toBe("applied");
    if (result.status === "applied") {
      expect(result.document.experience[0].description).toBe("Mô tả đã được người dùng duyệt.");
      expect(result.document.projects).toEqual(document.projects);
      expect(isCvDraftDirty(initialFingerprint, result.document, "modern-clean")).toBe(true);
    }
    expect(document.experience[0].description).toBe(target!.sourceText);
  });

  // Từ chối áp dụng nếu nội dung nguồn đã sửa hoặc mục đã xóa, không tự ánh xạ sang mục kế tiếp.
  it("không áp dụng lên nguồn đã đổi hoặc mục đã bị xóa", () => {
    const document = createDemoCv();
    const ref = { type: "project" as const, id: document.projects[0].id };
    const target = getCvAiTargetSnapshot(document, "guidance", ref)!;
    const changedDocument = {
      ...document,
      projects: document.projects.map((item) =>
        item.id === ref.id ? { ...item, description: `${item.description} đã sửa` } : item,
      ),
    };
    const deletedDocument = {
      ...document,
      projects: document.projects.filter((item) => item.id !== ref.id),
    };

    expect(
      applyCvAiSuggestion(changedDocument, "guidance", ref, target.fingerprint, "Đề xuất"),
    ).toEqual({ status: "stale", reason: "source-changed" });
    expect(
      applyCvAiSuggestion(deletedDocument, "guidance", ref, target.fingerprint, "Đề xuất"),
    ).toEqual({ status: "stale", reason: "target-deleted" });
  });

  // Áp dụng hỗ trợ vào các trường còn lại đúng section và giữ nguyên mọi dữ liệu lân cận.
  it("cập nhật đúng summary, học vấn và kỹ năng mà không chạm section khác", () => {
    const document = createDemoCv();
    const cases = [
      { mode: "guidance" as const, ref: { type: "summary" as const } },
      {
        mode: "guidance" as const,
        ref: { type: "education" as const, id: document.education[0].id },
      },
      {
        mode: "guidance" as const,
        ref: { type: "skill" as const, id: document.skills[0].id },
      },
    ];

    for (const { mode, ref } of cases) {
      const target = getCvAiTargetSnapshot(document, mode, ref)!;
      const result = applyCvAiSuggestion(document, mode, ref, target.fingerprint, "Nội dung đã duyệt");
      expect(result.status).toBe("applied");
      if (result.status === "applied") {
        if (ref.type === "summary") {
          expect(result.document.summary).toBe("Nội dung đã duyệt");
        } else if (ref.type === "education") {
          expect(result.document.education[0].details).toBe("Nội dung đã duyệt");
          expect(result.document.education[0].id).toBe(document.education[0].id);
        } else {
          expect(result.document.skills[0].name).toBe("Nội dung đã duyệt");
          expect(result.document.skills[0].id).toBe(document.skills[0].id);
        }
        expect(result.document.experience).toEqual(document.experience);
        expect(result.document.projects).toEqual(document.projects);
      }
    }
  });

  // Hủy request khi nội dung nguồn đổi trong lúc tải và bỏ phản hồi muộn dù adapter bỏ qua abort.
  it("đánh dấu request stale khi nội dung nguồn đổi trong khi đang tải", async () => {
    const document = createDemoCv();
    const deferred = createDeferred<unknown>();
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        return deferred.promise;
      },
    };
    const harness = createHarness(adapter, document);
    const request = harness.controller.request("guidance", {
      type: "project",
      id: document.projects[0].id,
    });

    harness.setDocument({
      ...document,
      projects: document.projects.map((item, index) =>
        index === 0 ? { ...item, description: "Đã thay đổi khi đang tải" } : item,
      ),
    });
    harness.controller.notifyDocumentChanged();
    deferred.resolve(createAssistantResponse(
      { type: "project", id: document.projects[0].id },
      "Phản hồi cũ",
    ));
    await request;

    expect(harness.states.at(-1)).toMatchObject({ status: "stale", reason: "source-changed" });
  });

  // Giữ response đã có nhưng khóa áp dụng nếu người dùng sửa nguồn sau khi nhận gợi ý.
  it("đánh dấu kết quả đã hiển thị là stale khi nguồn tiếp tục thay đổi", async () => {
    const document = createDemoCv();
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        return createAssistantResponse(
          { type: "experience", id: document.experience[0].id },
          "Có gợi ý",
          "Bản đề xuất",
        );
      },
    };
    const harness = createHarness(adapter, document);
    const ref = { type: "experience" as const, id: document.experience[0].id };
    await harness.controller.request("star", ref);
    harness.setDocument({
      ...document,
      experience: document.experience.map((item, index) =>
        index === 0 ? { ...item, description: "Nguồn đã được sửa" } : item,
      ),
    });
    harness.controller.notifyDocumentChanged();

    expect(harness.states.at(-1)).toMatchObject({
      status: "stale",
      reason: "source-changed",
      response: { message: "Có gợi ý" },
      editedText: "Bản đề xuất",
    });
  });

  // Mục bị xóa trong lúc tải phải giữ ref cũ và cấm kết quả áp dụng sang bất kỳ mục nào khác.
  it("đánh dấu mục đã xóa trong lúc tải thay vì chọn mục khác", async () => {
    const document = createDemoCv();
    const deferred = createDeferred<unknown>();
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        return deferred.promise;
      },
    };
    const harness = createHarness(adapter, document);
    const request = harness.controller.request("star", {
      type: "experience",
      id: document.experience[0].id,
    });

    harness.setDocument({
      ...document,
      experience: document.experience.slice(1),
    });
    harness.controller.notifyDocumentChanged();
    deferred.resolve(createAssistantResponse(
      { type: "experience", id: document.experience[0].id },
      "Phản hồi cũ",
      "STAR cũ",
    ));
    await request;

    expect(harness.states.at(-1)).toMatchObject({ status: "stale", reason: "target-deleted" });
  });

  // Không cho phản hồi của request trước ghi đè một yêu cầu mới hơn khi adapter chưa dừng promise.
  it("bỏ qua phản hồi request cũ sau khi người dùng yêu cầu lại", async () => {
    const document = createDemoCv();
    const first = createDeferred<unknown>();
    const second = createDeferred<unknown>();
    const queued = [first, second];
    const adapter: CvAiAssistantAdapter = {
      suggest: () => queued.shift()!.promise,
    };
    const harness = createHarness(adapter, document);
    const ref = { type: "project" as const, id: document.projects[0].id };
    const firstRequest = harness.controller.request("guidance", ref);
    const secondRequest = harness.controller.request("guidance", ref);

    second.resolve(createAssistantResponse(ref, "Kết quả mới", "Bản mới"));
    await secondRequest;
    first.resolve(createAssistantResponse(ref, "Kết quả cũ", "Bản cũ"));
    await firstRequest;

    expect(harness.states.at(-1)).toMatchObject({
      status: "result",
      response: { message: "Kết quả mới" },
    });
  });

  // Chỉnh sửa đề xuất nằm trong controller; reset tương đương bỏ qua và không cập nhật document.
  it("cho sửa rồi bỏ đề xuất mà không thay CvDocument", async () => {
    const document = createDemoCv();
    const adapter: CvAiAssistantAdapter = {
      async suggest() {
        return createAssistantResponse(
          { type: "project", id: document.projects[0].id },
          "Nêu tác động",
          "Bản nháp",
        );
      },
    };
    const harness = createHarness(adapter, document);
    await harness.controller.request("star", {
      type: "project",
      id: document.projects[0].id,
    });
    harness.controller.editSuggestion("Bản nháp do người dùng sửa");

    expect(harness.states.at(-1)).toMatchObject({
      status: "result",
      editedText: "Bản nháp do người dùng sửa",
    });
    harness.controller.reset();
    expect(harness.states.at(-1)).toEqual({ status: "idle" });
    expect(harness.getDocument()).toEqual(document);
  });
});
