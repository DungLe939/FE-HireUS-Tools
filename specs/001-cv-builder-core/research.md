> **Ghi chú GR-FE-03 (26/12/2026): tài liệu lịch sử.** Nội dung dưới ghi lại core/demo hoặc checkpoint cũ, không là current setup, approved behavior hoặc integrated verification. Xem [README hiện tại](../../README.md) và [CV/PDF guide](../../docs/cv-builder-pdf.md); source hierarchy ở PROJECT_SOURCES.md. Không kế thừa claims runtime/counter cũ cho candidate hiện tại.

# Research: CV Builder Core

**Date**: 2026-11-14
**Feature**: specs/001-cv-builder-core/spec.md
**CNPM-Docs revision consulted**: 5777fba54cb0817b1497cf6a8c164835b78143a1

## Findings

1. The current Frontend is a Next.js App Router starter using React 19.3.0, TypeScript 5.9.3, npm and CSS Modules. It has no shared App Shell, shared UI library, API client, form library, test script or test framework.
2. The root starter page and stylesheet were the only existing page UI. Commit `8a464d4a418704fc303292dee41084dde3bb6471` now establishes shared visual tokens; this public demo route uses those tokens without adding unauthorised navigation or authentication UI.
3. The central Requirements Analysis identifies live CV editing/preview (FR-CV-02), template selection (FR-CV-05), shared CV data (BR-CV-04), and a clear editing experience (NFR-CV-01). The user request narrows this implementation to a frontend-only first slice.
4. The Backend contract directories contain ownership READMEs but no CV, Profile or OpenAPI schema. Backend AGENTS.md reports the app is still a starter. Therefore the implementation must not invent API behavior.
5. The user confirmed that only full name is required and that this feature's UI is Vietnamese.
6. No technology choice needs additional dependencies or external research for this slice.

## Decisions

### Keep one in-memory CV document as the source for both form and preview

- **Decision**: Store one typed CV document in the interactive workspace and pass it to the chosen renderer.
- **Rationale**: This preserves content when switching templates and avoids synchronization bugs.
- **Alternatives considered**: Store separate form and preview copies; rejected because it duplicates data and requires synchronization effects.

### Keep the route server-rendered and the interactive workspace client-rendered

- **Decision**: Keep the route page as a Server Component and add a Client Component only for local editing and template interactions.
- **Rationale**: This matches the repository instructions and confines browser state to the part that needs it.
- **Alternatives considered**: Mark the entire route tree as client-rendered; rejected because static route metadata and the page wrapper do not need browser state.

### Follow the shared HireUS UI context

- **Decision**: Consume the shared color, typography, spacing, radius and accessibility tokens defined in `.agents/rules/ui_context.md`.
- **Rationale**: The latest repository commit establishes the visual source of truth for new and changed UI. CV template differences remain structural and do not introduce a conflicting palette.
- **Alternatives considered**: Keep the earlier local Denim Blue & Warm Ivory palette; rejected because it conflicts with the committed warm ember/ash design rules.

### Do not integrate Profile, persistence or Backend services in this slice

- **Decision**: Use synthetic data in current page state and clearly mark it as not saved.
- **Rationale**: No approved API schema or working authentication/Profile integration is available; the user requested an isolated demo slice.
- **Alternatives considered**: Fake endpoint calls, browser persistence or mocked “saved” success; rejected because they could misrepresent product behavior.

### Use repository checks and manual interaction validation

- **Decision**: Run lint, TypeScript typecheck and production build; follow the manual flow in quickstart.
- **Rationale**: Those checks exist today, while no FE test framework is configured and the Constitution prohibits adding one without a team decision.
- **Alternatives considered**: Add Jest/Vitest or a custom harness; not part of this task's dependency scope.

## Source Snapshot Notes

The CNPM-Docs checkout was at the recorded commit and one commit behind origin/main when reviewed. Its only remote-tracking delta was an unrelated Job Matching image. The untracked Week02 archive's Requirements Analysis file matched the checked-out submission byte-for-byte.
