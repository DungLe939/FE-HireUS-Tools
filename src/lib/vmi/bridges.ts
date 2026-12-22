import type { VmiLanguage, VmiStage } from "./types";

// 8 nhóm câu đệm chuyển tiếp khớp chính xác với backend/src/vmi/data/transition-bridges.ts (80 câu WAV sẵn trong DB/Storage).
export type VmiBridgeGroup =
  | "SESSION_WELCOME"
  | "OPENING_TO_TECH"
  | "TECH_NEXT"
  | "LONG_ANSWER_ACK"
  | "SHORT_ANSWER_ACK"
  | "TO_CLOSING"
  | "FINAL_WRAPUP"
  | "EARLY_FINISH_WRAPUP";

// Danh sách mã câu đệm hợp lệ theo từng tình huống để xoay vòng tự nhiên, không bị lặp trong một phiên.
const BRIDGE_IDS_BY_GROUP: Record<VmiBridgeGroup, readonly string[]> = {
  SESSION_WELCOME: ["welcome_1", "welcome_2", "welcome_3", "welcome_4", "welcome_5"],
  OPENING_TO_TECH: ["opening_1", "opening_2", "opening_3", "opening_4", "opening_5"],
  TECH_NEXT: [
    "tech_1",
    "tech_2",
    "tech_3",
    "tech_4",
    "tech_5",
    "tech_6",
    "tech_7",
    "tech_8",
    "tech_9",
    "tech_10",
  ],
  LONG_ANSWER_ACK: ["long_1", "long_2", "long_3", "long_4"],
  SHORT_ANSWER_ACK: ["short_1", "short_2", "short_3", "short_4"],
  TO_CLOSING: ["closing_1", "closing_2", "closing_3", "closing_4"],
  FINAL_WRAPUP: ["wrapup_1", "wrapup_2", "wrapup_3", "wrapup_4"],
  EARLY_FINISH_WRAPUP: ["early_1", "early_2", "early_3", "early_4"],
};

// Ngưỡng thời lượng trả lời (giây) để chọn sắc thái câu đệm ngắn/dài tự nhiên ở chặng chuyên môn.
const SHORT_ANSWER_THRESHOLD_SEC = 18;
const LONG_ANSWER_THRESHOLD_SEC = 90;

// Xác định nhóm câu đệm phù hợp nhất theo chặng hiện tại, vị trí câu hỏi và thời lượng vừa trả lời.
export function resolveBridgeGroup(
  currentStage: VmiStage,
  currentTurnIndex: number,
  targetQuestionCount: number,
  answerDurationSeconds?: number,
): VmiBridgeGroup {
  if (currentTurnIndex >= targetQuestionCount) {
    return "FINAL_WRAPUP";
  }
  if (currentStage === "OPENING") {
    return "OPENING_TO_TECH";
  }
  if (currentTurnIndex === targetQuestionCount - 1) {
    return "TO_CLOSING";
  }
  if (typeof answerDurationSeconds === "number" && answerDurationSeconds >= LONG_ANSWER_THRESHOLD_SEC) {
    return "LONG_ANSWER_ACK";
  }
  if (
    typeof answerDurationSeconds === "number" &&
    answerDurationSeconds > 0 &&
    answerDurationSeconds < SHORT_ANSWER_THRESHOLD_SEC
  ) {
    return "SHORT_ANSWER_ACK";
  }
  return "TECH_NEXT";
}

// Chọn một mã câu đệm chưa phát trong phiên hiện tại (ưu tiên ngẫu nhiên nhẹ nhưng tránh lặp câu đã dùng).
export function pickNextBridgeId(
  group: VmiBridgeGroup,
  usedIds: Set<string>,
): string {
  const candidates = BRIDGE_IDS_BY_GROUP[group];
  const fresh = candidates.filter(id => !usedIds.has(id));
  const pool = fresh.length > 0 ? fresh : candidates;
  const chosen = pool[Math.floor(Math.random() * pool.length)] ?? candidates[0];
  usedIds.add(chosen);
  return chosen;
}

// Chọn một câu chào mở đầu buổi phỏng vấn (trước câu hỏi 1).
export function pickWelcomeBridgeId(usedIds: Set<string>): string {
  return pickNextBridgeId("SESSION_WELCOME", usedIds);
}

// Chọn một câu kết thúc lịch sự khi ứng viên chủ động bấm Kết thúc phỏng vấn sớm.
export function pickEarlyFinishBridgeId(usedIds: Set<string>): string {
  return pickNextBridgeId("EARLY_FINISH_WRAPUP", usedIds);
}

// Trả về các mã câu đệm nên preload trước cho lượt hiện tại để đảm bảo phát tức thì < 20ms.
export function getInitialPreloadBridgeIds(
  currentStage: VmiStage,
  currentTurnIndex: number,
  targetQuestionCount: number,
): string[] {
  const ids = new Set<string>();
  const immediateGroup = resolveBridgeGroup(currentStage, currentTurnIndex, targetQuestionCount);
  ids.add(BRIDGE_IDS_BY_GROUP[immediateGroup][0]);

  if (currentTurnIndex === 1) {
    ids.add(BRIDGE_IDS_BY_GROUP.SESSION_WELCOME[0]);
  }
  if (currentStage === "TECHNICAL" && currentTurnIndex < targetQuestionCount - 1) {
    ids.add(BRIDGE_IDS_BY_GROUP.SHORT_ANSWER_ACK[0]);
    ids.add(BRIDGE_IDS_BY_GROUP.LONG_ANSWER_ACK[0]);
  }
  ids.add(BRIDGE_IDS_BY_GROUP.EARLY_FINISH_WRAPUP[0]);
  return Array.from(ids);
}

// Kiểm tra ngôn ngữ hợp lệ trước khi tạo URL câu đệm.
export function isBridgeLanguage(lang: string): lang is VmiLanguage {
  return lang === "vi" || lang === "en";
}
