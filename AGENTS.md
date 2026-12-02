# Repository Guidelines

## Project Structure

This Next.js Pages Router app lets users design AWS infrastructure and export Terraform configuration. UI routes live in `src/pages/`, including `/designer` and `/download`. Server handlers for Terraform generation and OpenAI live in `src/pages/api/`.

- `src/components/Designer/` contains the React Flow canvas, service search, and configuration controls.
- `src/redux/designer/` holds designer state, models, and payload assembly. AWS schemas and templates live in `src/schema/aws/` and `src/templates/`.
- `src/styles/globals.css` holds global styles. Static AWS icons, images, and fonts live under `public/`.

## Build and Development

- `npm install` installs dependencies.
- `npm run dev` starts the development server at `http://localhost:3000`.
- `npm run build` creates the production build. Run `npm start` afterward to serve it locally.
- `npm run lint` invokes the Next.js ESLint command. This checkout has no ESLint configuration, so the command may prompt for setup.

Set `OPENAI_API_KEY` in `.env.local` when exercising the OpenAI handler. Keep credentials out of Git.

## Coding Style

Follow the surrounding file's style. Use two-space indentation in TSX, PascalCase for React components, and camelCase for functions and Redux slice files such as `graphSlice.ts`. Use the `@/` alias for imports from `src/` across features. Keep types compatible with TypeScript strict mode and follow existing Tailwind utility patterns for layout.

## Testing

The repository has no automated test runner or coverage threshold. The `/test` and `/testing` routes are manual pages. For designer changes, open `/designer`, drag a service onto the canvas, edit its configuration, and verify the expected Terraform output through `/download`. Run the production build to check compilation and types.

## Commits and Pull Requests

Use short, lowercase, action-oriented commit subjects, following examples such as `show recommendations by default`. In pull requests, describe the change and how you verified it, link any related issue, and include screenshots for visible UI changes.
