import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";

/**
 * GET /api/auth/me
 * Who is at the tablet right now. Returns 401 when signed out.
 */

export async function GET() {
  const session = await getSession();

  if (!session) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  return NextResponse.json({
    id: session.userId,
    name: session.name,
    role: session.role,
  });
}