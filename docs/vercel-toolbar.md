# Vercel Toolbar regression procedure

The web app includes `@vercel/toolbar` in its npm workspace. It is mounted in
its own Suspense boundary, outside the application content, only when the page
URL has `vercel-toolbar=1`. This is an explicit visibility preference, not an
application staff role or an authorization bypass: Vercel separately authenticates
access to the toolbar and project.

## Use on a deployed site

1. Sign in to vercel.com in the same browser profile with access to the project.
2. Open the deployment URL with `?vercel-toolbar=1` (or append
   `&vercel-toolbar=1` if it already has a query string).
3. Activate the toolbar and check a comment or the menu. Normal visits without
   that query do not inject the package's toolbar. Re-add it after navigating to
   another page; remove it and reload to return to the default.
4. The Chrome extension and Vercel's preview injection remain independently
   controlled by Vercel settings. This query does not suppress either one.

The package does not configure localhost injection; that requires the
[local development setup](https://vercel.com/docs/vercel-toolbar/in-production-and-localhost/add-to-localhost).

## Verify changes

- Run `npm test --workspace=apps/web -- src/components/__tests__/DeploymentToolbar.test.tsx src/lib/__tests__/csp-toolbar.test.ts src/lib/__tests__/csp-turnstile.test.ts`.
- Run the web type check and lint, then inspect a preview of the exact PR head.
- Compare a normal visit and an opted-in visit. Confirm the app remains usable
  and that toolbar resources are not blocked by CSP. A signed-out preview check
  does not prove authenticated comments or the user's Chrome extension work.
- Keep the restrictive CSP defaults and checkout origins. Add only the origins
  listed in the [official toolbar CSP guidance](https://vercel.com/docs/vercel-toolbar/managing-toolbar#using-a-content-security-policy),
  not a wildcard or a disabled policy.

The existing CSP did not allow `vercel.live` in any toolbar directive. This is
a source-confirmed blocker for toolbar resources, not proof of the cause of any
particular browser's extension failure.
