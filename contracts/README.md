# Backend-owned API contracts và Frontend consumers

Backend sở hữu authoritative request/response/status/auth contracts; Frontend chỉ tiêu thụ, không tạo bản sao OpenAPI/schema có thể drift. Khi thay operation phải review input/output/errors/auth/ownership và thống nhất owner trước implementation.

GR-FE-03 read-only reference: Backend integration candidate HEAD6821f57f4ba17f4a3f6321914e7d812eb0ce5966, official MERGE_HEAD57d558886cd01899be663c25b4646b0bab2fad11, staged source tree baseline04f52bd1557a5f3b3998d652964e5f03e5360b54. Contracts đang thuộc integration snapshot, không giả là đã có independent release tag. Hash từng file được lưu ở GR-FE-03 architecture/API evidence ngoài repository.

| Authoritative file trong Backend | Consumer Frontend | Nhóm API |
| --- | --- | --- |
| contracts/cv-v1.md | src/features/cv-builder/lib/cv-http-repository.ts | Templates/CV CRUD; UUID do server cấp; expectedUpdatedAt giữ nguyên |
| contracts/auth-profile-v1.md | cv-profile-http-adapter.ts | Profile cá nhân đã xác thực |
| contracts/achievements-v1.md | achievement-http-repository.ts | Achievement CRUD/GitHub metadata; snapshot CV độc lập |
| contracts/seekerbot-v1.md | cv-ai-assistant-http-adapter.ts | AI server proxy cho selected CV content; không khóa AI trong Frontend |
| contracts/job-matching.openapi.yaml | src/app/(app)/job-matching/_lib/job-matching-api.ts | PDF upload/analysis/retry/history/Skill Gap |
| contracts/vmi.openapi.yaml | src/lib/vmi/api-client.ts qua Next BFF | VMI options/sessions/audio/transcribe/answers/report |

CV/Profile/Achievement dùng /api/v1 routes; Job Matching dùng /job-matching; VMI BFF /api/vmi forward /vmi. PDF là Next Node handler /api/cv-builder/export-pdf, không suy ra Nest PDF route.

Bearer auth và data ownership là trách nhiệm Backend theo từng contract; frontend API handlers còn phải tự auth/same-origin. Không xem page layout/Proxy là thay thế authorization. Migration/deployment notes trong Backend contract có thể là lịch sử; không suy chúng đã áp dụng hoặc runtime verified.

Outstanding source/requirement issues và owner được ghi trong GR-FE-03 report: PA02 confirmation vs one-step JM và OpenAPI legacy confirmation/DevUserIdHeader notes cần Backend/Tech Lead đối chiếu. Không sửa Frontend hoặc Backend để workaround PostgreSQL/VMI blockers.
