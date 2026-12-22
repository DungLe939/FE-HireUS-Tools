export interface PrintPreviewErrorDiagnostic {
  name: string;
  stackFrames: string[];
}

// Giữ thông tin kỹ thuật hữu ích nhưng bỏ message có thể chứa dữ liệu CV do thư viện xử lý.
export function getPrintPreviewErrorDiagnostic(
  error: unknown,
): PrintPreviewErrorDiagnostic {
  if (!(error instanceof Error)) {
    return { name: "UnknownError", stackFrames: [] };
  }

  return {
    name: error.name || "Error",
    stackFrames: error.stack?.split("\n").slice(1, 9).map((frame) => frame.trim()) ?? [],
  };
}
