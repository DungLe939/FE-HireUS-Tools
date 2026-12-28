> **Ghi chú GR-FE-03 (26/12/2026): tài liệu lịch sử.** Nội dung dưới ghi lại core/demo hoặc checkpoint cũ, không là current setup, approved behavior hoặc integrated verification. Xem [README hiện tại](../../README.md) và [CV/PDF guide](../../docs/cv-builder-pdf.md); source hierarchy ở PROJECT_SOURCES.md. Không kế thừa claims runtime/counter cũ cho candidate hiện tại.

# Implementation Plan: CV Builder Core — Editor, Live Preview and Two Templates

**Branch**: 001-cv-builder-core (Spec Kit directory; Git branch remains main) | **Date**: 2026-11-14 | **Spec**: specs/001-cv-builder-core/spec.md

## Summary

Implement a self-contained Frontend route for editing a synthetic CV draft and viewing it immediately in one of two presentation templates. The editor, preview and templates share one typed CV document. The draft remains in page memory; there is no authentication, Profile lookup, persistence, API call, or AI behavior.

The UI uses Vietnamese copy from a feature-local message file and the shared HireUS semantic tokens in `.agents/rules/ui_context.md`. Modern Clean is the initial template. The existing App Router, strict TypeScript, CSS Modules and npm setup remain in place.

## Technical Context

- **Language/Version**: TypeScript 5.9.3 (lockfile); runtime Node.js 24.15.0.
- **Primary Dependencies**: Existing Next.js 16.4.6, React 19.3.0 and React DOM 19.3.0. No new dependencies.
- **Storage**: In-memory React state for the current page session only; reload restores synthetic demo data.
- **Testing**: No test framework or test script exists. Verify interactions manually and run npm run lint, npx tsc --noEmit and npm run build.
- **Target Platform**: Next.js App Router web application; desktop, tablet and mobile browsers.
- **Project Type**: Existing single-project Frontend application.
- **Performance Goals**: No project-specific latency target is defined. Updates must not wait on a network request or page reload.
- **Constraints**: Keep the route independent of authentication and backend services; use shared visual tokens without introducing an App Shell/navigation behavior, and do not add an API client, Profile integration, persistence, a form library, a test framework or other feature scope.
- **Current Runtime Note**: npm is 11.12.1. The package lock currently resolves @types/node from the Node 20 line; this task does not change runtime or type packages.

## Constitution Check

The current Frontend Constitution is Draft / Unratified. Its repository instructions and task principles are followed for this implementation.

| Principle | Check |
| --- | --- |
| Central Sources | Pass. The spec cites the CNPM-Docs snapshot and relevant requirement IDs; it does not duplicate the Proposal. |
| Spec-Bounded Delivery | Pass. The route implements only the direct CV Builder Core scope. User confirmed required field and interface language. |
| Backend-Owned Contracts | Pass. No CV/Profile API contract is present; the feature makes no Backend calls or claims persistence. |
| Server-Safe Frontend | Pass. The route remains a Server Component; only the interactive editor workspace is client-rendered. No secrets or privileged operations exist. |
| Scoped, Verified Changes | Pass. No other repository, commit, push, framework upgrade or unrelated application behavior is changed. |
| Learning-Oriented Development | Pass. Completion report will explain the flow, file responsibilities and verification in Vietnamese. |
| Technical Constraints | Pass. Preserve the verified Next.js, React, TypeScript, npm and alias setup. Do not add a test framework or coverage gate. |

No Constitution exception is required.

## Design

### Component Boundaries

- The route at src/app/cv-builder/page.tsx is a Server Component that supplies page metadata and renders the feature workspace.
- src/features/cv-builder/components/cv-builder-workspace.tsx is the Client Component owning one CV document, selected template, touched-field state and small-screen view mode.
- The editor form emits typed updates; it does not own a second copy of the CV.
- The preview receives the same current document and selected template.
- The Modern Clean and Engineering Project-Focused renderers are presentational components with the same input contract.
- Types, synthetic initial data and pure validation/link-safety helpers live under the CV Builder feature folder.
- Use existing CSS Modules and shared tokens from `.agents/rules/ui_context.md`; keep feature styling limited to layout and CV-template presentation. UI strings live in `src/features/cv-builder/i18n/vi.ts`.
- Use the existing @/* alias. Do not create a generic component library or service layer without a current requirement.

### State and Data Flow

1. The server route renders the interactive workspace.
2. The workspace initializes one CV document from synthetic demo data.
3. Form events update the matching document fields or list items.
4. The current document is passed directly to the chosen template during rendering; derived preview data is not copied into state or synchronized with an effect.
5. Template selection changes only the selected template identifier. All CV content remains in the same document.
6. Field validation is shown after the field is touched. Only full name is required; email and links are validated only when entered.
7. Only HTTP and HTTPS URLs become clickable links. Other values remain plain text or show a field error.
8. State is not persisted. The interface keeps a visible unsaved-demo notice.

### Visual Tokens

- Use the shared ember, ash, surface, border and semantic status tokens exactly as defined in `.agents/rules/ui_context.md` and registered in `src/app/globals.css`.
- Use Inter with the Vietnamese font subset and the documented typography roles, spacing scale, radii, control height and focus ring.
- Keep the editor/preview split required by this feature, but do not add navigation, sign-in behavior, gradients or a second feature palette.
- Both CV renderers use the shared ash/ember tokens while keeping distinct section order and document hierarchy.

## Project Structure

- src/app/layout.tsx — document language for the current Vietnamese Frontend UI.
- src/app/page.tsx — root entry redirects to the CV Builder route.
- src/app/cv-builder/page.tsx — server route and page metadata.
- src/features/cv-builder/types/cv-document.ts — CV and template types.
- src/features/cv-builder/data/demo-cv.ts — synthetic initial CV data.
- src/features/cv-builder/lib/cv-validation.ts — field validation and safe-link parsing.
- src/features/cv-builder/lib/cv-document-utils.ts — shared non-empty section check for both renderers.
- src/features/cv-builder/components/cv-builder-workspace.tsx — interactive state owner and responsive workspace.
- src/features/cv-builder/components/cv-editor-form.tsx — accessible form and dynamic list editing.
- src/features/cv-builder/components/cv-section.tsx — small feature-local section wrapper shared by both CV renderers.
- src/features/cv-builder/components/cv-preview.tsx — shared preview boundary.
- src/features/cv-builder/components/cv-template-selector.tsx — two-template selection control.
- src/features/cv-builder/i18n/vi.ts — Vietnamese UI copy and validation messages.
- src/features/cv-builder/components/templates/modern-clean-template.tsx — default renderer.
- src/features/cv-builder/components/templates/engineering-project-focused-template.tsx — second renderer.
- src/features/cv-builder/styles/cv-builder.module.css — feature layout and controls consuming shared design tokens.
- src/features/cv-builder/styles/cv-templates.module.css — document preview layouts shared by both renderers.

No external interface is introduced, so this feature does not add a contract under specs/001-cv-builder-core/contracts/.

## Validation Strategy

- Manually follow the scenarios in specs/001-cv-builder-core/quickstart.md.
- Run the repository's existing lint, TypeScript and production-build checks.
- Do not create a new test framework. Report that automated interaction tests are unavailable in the current repository setup.
- Inspect the final Git diff to confirm the change set contains only this feature, its Spec Kit artifacts, and the minimum route language/entry-point changes.

## Complexity Tracking

No Constitution violations or additional architecture layers are introduced.
