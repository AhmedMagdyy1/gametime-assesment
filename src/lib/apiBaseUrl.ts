import { headers } from "next/headers";

/**
 * Next.js compiles Server Components / Server Actions and Route Handlers as
 * separate module graphs (confirmed by hand: a session created through a
 * Server Action was invisible to `GET /api/session/:id` even inside the same
 * dev server process). A module-level singleton is therefore NOT guaranteed
 * to be shared between them. The fix: Route Handlers are the only code that
 * touches `src/lib/store.ts`; every other surface — including our own
 * Server Components and Server Actions — reaches the store the same way an
 * external client would, over HTTP. This also matches the stack boundary the
 * spec calls for ("API routes = backend; page routes = the two frontend
 * surfaces").
 */
export async function getBaseUrl(): Promise<string> {
  const headersList = await headers();
  const host = headersList.get("host");
  const protocol = headersList.get("x-forwarded-proto") ?? "http";
  return `${protocol}://${host}`;
}
