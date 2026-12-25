import { NextResponse, type NextRequest } from "next/server";
import { getViewer } from "@/lib/authz";
import { searchKnowledgeBase } from "@/lib/queries";
import { rateLimit } from "@/lib/rate-limit";
import { searchQuerySchema } from "@/lib/validation";

export async function GET(req: NextRequest) {
  const viewer = await getViewer();
  if (!viewer) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const limit = rateLimit(`search:${viewer.id}`, 120, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many searches. Slow down a little." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } },
    );
  }

  const parsed = searchQuerySchema.safeParse(req.nextUrl.searchParams.get("q") ?? "");
  if (!parsed.success) return NextResponse.json({ results: [] });

  const results = await searchKnowledgeBase(parsed.data);
  return NextResponse.json({ results }, { headers: { "Cache-Control": "private, no-store" } });
}
