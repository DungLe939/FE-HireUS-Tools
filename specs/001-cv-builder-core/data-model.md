> **Ghi chú GR-FE-03 (26/12/2026): tài liệu lịch sử.** Nội dung dưới ghi lại core/demo hoặc checkpoint cũ, không là current setup, approved behavior hoặc integrated verification. Xem [README hiện tại](../../README.md) và [CV/PDF guide](../../docs/cv-builder-pdf.md); source hierarchy ở PROJECT_SOURCES.md. Không kế thừa claims runtime/counter cũ cho candidate hiện tại.

# Data Model: CV Builder Core

The Frontend document is a feature-local editing model. It is not a Backend DTO, persistence schema or API contract.

## CV Document

One CV document is held by the workspace for the current page session.

| Field | Shape | Rule |
| --- | --- | --- |
| personalInfo.fullName | string | Required after trimming whitespace. |
| personalInfo.headline | string | Optional. |
| personalInfo.email | string | Optional; valid email format if non-empty. |
| personalInfo.phone | string | Optional free-form contact value. |
| personalInfo.location | string | Optional. |
| summary | string | Optional. |
| education | EducationItem[] | Zero or more entries. |
| experience | ExperienceItem[] | Zero or more entries. |
| projects | ProjectItem[] | Zero or more entries. |
| skills | SkillItem[] | Zero or more entries. |
| links | LinkItem[] | Zero or more entries; only HTTP/HTTPS URLs are clickable. |

## Repeating Items

- EducationItem: id, school, program or degree, period, and optional details.
- ExperienceItem: id, organization, role, period, and optional description.
- ProjectItem: id, name, optional technology labels, and optional description.
- SkillItem: id and name.
- LinkItem: id, label, and URL.

Each list item has a stable local id for React rendering and editing. These ids are not business identifiers and are not persisted.

## Presentation State

- TemplateId: modern-clean or engineering-project-focused.
- The selected template is separate from the CV document. Changing it must not mutate the document.
- The selected mobile panel is transient view state and is not CV data.

## Validation and Safe Rendering

- Full name is the only required field, as confirmed by the user.
- Email is checked only when non-empty.
- An empty URL is allowed; a URL is clickable only when it parses with protocol http: or https:.
- CV values are rendered as text, never as injected HTML.
- Empty repeating sections are omitted in the preview.
- No server persistence or cross-account ownership is modeled in this slice.