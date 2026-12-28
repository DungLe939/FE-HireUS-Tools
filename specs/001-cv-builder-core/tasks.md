> **Ghi chú GR-FE-03 (26/12/2026): tài liệu lịch sử.** Nội dung dưới ghi lại core/demo hoặc checkpoint cũ, không là current setup, approved behavior hoặc integrated verification. Xem [README hiện tại](../../README.md) và [CV/PDF guide](../../docs/cv-builder-pdf.md); source hierarchy ở PROJECT_SOURCES.md. Không kế thừa claims runtime/counter cũ cho candidate hiện tại.

---
description: "Implementation task list for CV Builder Core"
---

# Tasks: CV Builder Core

**Input**: Design documents in specs/001-cv-builder-core/

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, quickstart.md

**Tests**: No automated test framework is configured. Manual acceptance checks and the repository lint, TypeScript and build checks are required; no package or test framework is added.

## Phase 1: Setup

**Purpose**: Make the requested route discoverable and align the document language with the confirmed Vietnamese UI.

- [x] T001 Set the root document language to Vietnamese in src/app/layout.tsx.
- [x] T002 Make the root entry route redirect to the CV Builder in src/app/page.tsx.

## Phase 2: Foundational

**Purpose**: Define the single document model, local demo data and field validation used across stories.

- [x] T003 Define CV document, repeating-item and template types in src/features/cv-builder/types/cv-document.ts.
- [x] T004 [P] Add synthetic student CV demo data in src/features/cv-builder/data/demo-cv.ts.
- [x] T005 [P] Add required-name, optional-email and safe HTTP/HTTPS URL validation in src/features/cv-builder/lib/cv-validation.ts, plus shared non-empty section detection in src/features/cv-builder/lib/cv-document-utils.ts.

**Checkpoint**: Shared model, sample data and validation rules are ready. No API, auth or persistence layer is introduced.

## Phase 3: User Story 1 - Enter and edit CV content (Priority: P1)

**Goal**: Let a user edit core CV fields and immediately see the same document in the default preview.

**Independent Test**: Run the manual User Story 1 checks in specs/001-cv-builder-core/quickstart.md.

- [x] T006 Create the server-rendered CV Builder route and page metadata in src/app/cv-builder/page.tsx.
- [x] T007 Create the interactive workspace with one document state and a mobile editor/preview view mode in src/features/cv-builder/components/cv-builder-workspace.tsx.
- [x] T008 Create accessible controlled inputs for personal information, contact details and summary in src/features/cv-builder/components/cv-editor-form.tsx.
- [x] T009 Create the preview boundary, shared section wrapper and default Modern Clean renderer in src/features/cv-builder/components/cv-preview.tsx, src/features/cv-builder/components/cv-section.tsx and src/features/cv-builder/components/templates/modern-clean-template.tsx.
- [x] T010 Apply the shared UI context tokens to the editor layout, preview paper, focus/error styles and responsive behavior in src/app/globals.css, src/features/cv-builder/styles/cv-builder.module.css and src/features/cv-builder/styles/cv-templates.module.css.
- [ ] T011 Run the User Story 1 manual acceptance checks from specs/001-cv-builder-core/quickstart.md and record any issue before continuing.

## Phase 4: User Story 2 - Manage CV sections (Priority: P1)

**Goal**: Allow users to add and remove education, experience, projects, skills and links while keeping the preview consistent and safe.

**Independent Test**: Run the manual User Story 2 checks in specs/001-cv-builder-core/quickstart.md.

- [x] T012 Add accessible add/remove controls and stable item updates for education, experience, projects, skills and links in src/features/cv-builder/components/cv-editor-form.tsx.
- [x] T013 Render every current section, omit empty sections and wrap long content in src/features/cv-builder/components/templates/modern-clean-template.tsx and src/features/cv-builder/styles/cv-templates.module.css.
- [x] T014 Ensure link values are rendered as clickable links only when safe in src/features/cv-builder/components/templates/modern-clean-template.tsx and src/features/cv-builder/lib/cv-validation.ts.
- [ ] T015 Run the User Story 2 manual acceptance checks from specs/001-cv-builder-core/quickstart.md and record any issue before continuing.

## Phase 5: User Story 3 - Switch CV templates (Priority: P2)

**Goal**: Provide both selected presentation styles over the same CV document.

**Independent Test**: Run the manual User Story 3 checks in specs/001-cv-builder-core/quickstart.md.

- [x] T016 Add the two-option template selector and preserve document state when switching in src/features/cv-builder/components/cv-template-selector.tsx and src/features/cv-builder/components/cv-builder-workspace.tsx.
- [x] T017 Add the Engineering Project-Focused renderer using the same document input in src/features/cv-builder/components/templates/engineering-project-focused-template.tsx and src/features/cv-builder/components/cv-preview.tsx.
- [x] T018 Add responsive CV paper styling for the second template in src/features/cv-builder/styles/cv-templates.module.css.
- [ ] T019 Run the User Story 3 manual acceptance checks from specs/001-cv-builder-core/quickstart.md and record any issue before continuing.

## Phase 6: Polish and validation

**Purpose**: Verify the full feature without expanding dependencies or scope.

- [ ] T020 Run the full manual flow in specs/001-cv-builder-core/quickstart.md and verify the unsaved-demo message and empty states.
- [x] T021 Run npm run lint, npx tsc --noEmit and npm run build from the repository root as declared in package.json.
- [x] T022 Run git diff --check and review git status for unintended files or changes.

## Dependencies & Execution Order

- Setup tasks precede feature code because the root entry and document language establish the route context.
- Foundational task T003 precedes T004 and T005. T004 and T005 can be implemented independently after T003.
- User Story 1 depends on the foundational types, sample data and validation; it establishes the document state and default renderer.
- User Story 2 builds on the editor and Modern Clean renderer from User Story 1.
- User Story 3 adds the second renderer and selection over the existing document state.
- Polish depends on all three stories.
- No external API contract or shared App Shell dependency exists for this slice.

## Parallel Opportunities

- T004 and T005 can proceed in parallel after T003 because they affect separate files.
- Within a story, separate renderer and form files can be edited in parallel only when their shared imports and CSS are already defined.
- Stories are sequential in this repository because each story extends the same workspace and editor.

## Implementation Strategy

1. Complete setup and foundational types/data/validation.
2. Deliver User Story 1 as the initial working editor and live preview.
3. Extend the same editor and renderer for User Story 2.
4. Add the second template and selector for User Story 3.
5. Complete manual acceptance and configured repository checks.

## Notes

- Do not add a test runner, API client, persistence, auth, Profile integration or global design system.
- Do not mark a task complete until its implementation or validation has actually been performed.
- T011, T015, T019 and T020 remain pending: the route received a successful HTTP smoke test and validation logic received direct assertions, but interactive browser acceptance checks could not run because browser automation is unavailable in this environment.
