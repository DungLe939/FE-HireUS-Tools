import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Mic,
  RefreshCw,
  RotateCcw,
  Square,
  Subtitles,
  Volume2,
} from "lucide-react";

// Bộ biểu tượng dùng chung cho phân hệ VMI, chuẩn hóa theo lucide-react và nét 1.75px trên main.
interface IconProps {
  size?: number;
}

// Biểu tượng micro cho nút ghi âm và tiêu đề khu vực luyện phỏng vấn.
export function MicIcon({ size = 18 }: IconProps) {
  return <Mic size={size} aria-hidden={true} />;
}

// Biểu tượng dừng ghi âm cho thao tác kết thúc lượt trả lời bằng giọng nói.
export function StopCircleIcon({ size = 18 }: IconProps) {
  return <Square size={size} aria-hidden={true} />;
}

// Biểu tượng loa cho bước kiểm tra âm thanh và phát lại câu hỏi TTS.
export function VolumeIcon({ size = 18 }: IconProps) {
  return <Volume2 size={size} aria-hidden={true} />;
}

// Biểu tượng tải lại danh sách phiên hoặc thử lại thao tác khi gặp lỗi mạng/AI.
export function RefreshIcon({ size = 16 }: IconProps) {
  return <RefreshCw size={size} aria-hidden={true} />;
}

// Biểu tượng hoàn tất cho trạng thái sẵn sàng thiết bị và phiên đã chấm điểm.
export function CheckCircleIcon({ size = 16 }: IconProps) {
  return <CheckCircle2 size={size} aria-hidden={true} />;
}

// Biểu tượng cảnh báo cho các thông báo lỗi quyền micro, kết nối hoặc AI.
export function AlertTriangleIcon({ size = 16 }: IconProps) {
  return <AlertTriangle size={size} aria-hidden={true} />;
}

// Biểu tượng đồng hồ cho bộ đếm thời gian ghi âm và trạng thái đang xử lý.
export function ClockIcon({ size = 16 }: IconProps) {
  return <Clock size={size} aria-hidden={true} />;
}

// Biểu tượng mũi tên quay lại danh sách phiên VMI.
export function ArrowLeftIcon({ size = 16 }: IconProps) {
  return <ArrowLeft size={size} aria-hidden={true} />;
}

// Biểu tượng bật/tắt phụ đề văn bản câu hỏi trên thanh điều khiển phòng phỏng vấn.
export function CaptionsIcon({ size = 16 }: IconProps) {
  return <Subtitles size={size} aria-hidden={true} />;
}

// Biểu tượng nghe lại câu hỏi trên thanh điều khiển đáy phòng phỏng vấn.
export function RotateCcwIcon({ size = 16 }: IconProps) {
  return <RotateCcw size={size} aria-hidden={true} />;
}
