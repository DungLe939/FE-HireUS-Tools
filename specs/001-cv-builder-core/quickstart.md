# Quickstart: CV Builder Core

## Prerequisites

- Node.js 24.15.0 and npm 11.12.1 were present during implementation.
- Install dependencies using the repository's existing lockfile only if the local node_modules directory is absent. This feature adds no package.

## Run the application

1. From the Frontend repository root, run: npm run dev
2. Open http://localhost:3000. The root entry opens the CV Builder.
3. The editor route is /cv-builder.

## Manual acceptance flow

1. Confirm the interface copy is Vietnamese and the initial preview uses Modern Clean.
2. Edit the full name and summary; confirm the preview updates immediately without a reload.
3. Clear the full name and blur the input; confirm the required-field message appears.
4. Enter an invalid email, then a valid email; confirm the error appears and clears.
5. Add and remove an education, experience, project, skill and link item; confirm the preview mirrors each change.
6. Enter a non-HTTP/HTTPS URL and confirm it is not a clickable preview link.
7. Switch to Engineering Project-Focused and back; confirm all CV content is preserved.
8. Remove all entries from a section; confirm no empty section or invented content appears.
9. At a narrow mobile width, switch between the editor and preview without horizontal page scrolling.
10. Confirm the interface always indicates this demo draft is not saved. Reload and verify that no saved-success state or persistent record is claimed.

## Repository checks

Run these commands from the repository root:

- npm run lint
- npx tsc --noEmit
- npm run build

There is no configured automated test runner in the current Frontend repository. The interaction checks above are manual acceptance checks.