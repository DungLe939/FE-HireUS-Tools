# REST API Contract Boundary

Backend is the authoritative owner of the REST API contract. Frontend consumes the approved contract and does not define or modify its source.

Before integrating an endpoint, identify the approved contract file in the Backend repository and record its repository-relative path plus the source commit, tag, or revision in the feature specification or change report.

If the contract does not specify the method, path, request and response shapes, error behavior, or authentication requirements needed by the task, leave those details unresolved and request Backend confirmation. Do not fabricate DTOs, endpoint conventions, or OpenAPI schemas.

Coordinate contract changes with Backend. Frontend may implement consumer types and adapters from an approved contract, but must not silently change the source contract or make a local copy that can drift.

## Consumer SeekerBot

Nguồn contract cho tích hợp này: ../Backend/contracts/seekerbot-v1.md. Backend sở hữu endpoint cùng request, response và lỗi. Tệp contract hiện ở working tree Backend, chưa có commit hoặc tag để cố định phiên bản; cần kiểm tra lại trước khi phát hành consumer. Frontend chỉ gửi mục CV được chọn, mode và yêu cầu người dùng qua NestJS.

## Consumer Achievement Library

Nguồn contract cho tích hợp này: `../Backend/contracts/achievements-v1.md` (phiên bản `1.0.0-proposed`, đang ở working tree Backend chờ migration `003` và `004` được áp dụng lên Supabase remote). Backend sở hữu toàn bộ endpoint `/api/v1/achievements`, payload, validation và RLS ownership qua Bearer token Supabase; Frontend chỉ tiêu thụ qua `src/features/cv-builder/lib/achievement-http-repository.ts` và giữ nguyên độc lập snapshot trong `CvDocument`.
