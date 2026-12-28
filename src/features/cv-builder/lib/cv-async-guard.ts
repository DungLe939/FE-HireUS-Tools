// Chấp nhận response chỉ khi ID, thứ tự request và vòng đời workspace đều còn khớp.
export function isCvAsyncResultCurrent(input: {
  requestedId: string;
  responseId: string;
  activeId: string | null;
  requestVersion: number;
  currentVersion: number;
  isMounted: boolean;
}): boolean {
  return (
    input.isMounted &&
    input.requestedId === input.responseId &&
    input.requestedId === input.activeId &&
    input.requestVersion === input.currentVersion
  );
}
