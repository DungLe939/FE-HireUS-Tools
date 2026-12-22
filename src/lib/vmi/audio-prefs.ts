// Tiện ích lưu lựa chọn thiết bị micro giữa màn hình mic-check và phòng phỏng vấn (tránh rơi nhầm micro mặc định trên OS).

const MIC_DEVICE_STORAGE_KEY = "hireus:vmi:mic-device-id";

// Đọc deviceId micro người dùng đã chọn/kiểm tra ở màn hình mic-check từ sessionStorage.
export function loadPreferredMicDeviceId(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.sessionStorage.getItem(MIC_DEVICE_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

// Lưu hoặc xóa deviceId micro ưu tiên để dùng nhất quán trong toàn bộ phiên phỏng vấn.
export function savePreferredMicDeviceId(deviceId: string): void {
  if (typeof window === "undefined") return;
  try {
    if (deviceId) {
      window.sessionStorage.setItem(MIC_DEVICE_STORAGE_KEY, deviceId);
    } else {
      window.sessionStorage.removeItem(MIC_DEVICE_STORAGE_KEY);
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn sessionStorage.
  }
}

// Mở luồng âm thanh với xử lý chống nhiễu/tự khuếch đại và fallback sang micro mặc định nếu deviceId cũ không còn kết nối.
export async function requestMicrophoneStream(preferredDeviceId?: string): Promise<MediaStream> {
  const baseConstraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };

  if (preferredDeviceId) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: {
          ...baseConstraints,
          deviceId: { exact: preferredDeviceId },
        },
      });
    } catch {
      // Nếu thiết bị đã lưu bị ngắt kết nối, tự động quay về micro mặc định của hệ thống.
      return navigator.mediaDevices.getUserMedia({ audio: baseConstraints });
    }
  }

  return navigator.mediaDevices.getUserMedia({ audio: baseConstraints });
}
