import { NextResponse } from "next/server";
import { getSession, type Role, type SessionPayload } from "./auth";

type Guard =
  | { ok: true; session: SessionPayload }
  | { ok: false; response: NextResponse };

export async function requireApi(): Promise<Guard> {
  const session = await getSession();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Not signed in" }, { status: 401 }),
    };
  }
  return { ok: true, session };
}

export async function requireRole(...roles: Role[]): Promise<Guard> {
  const auth = await requireApi();
  if (!auth.ok) return auth;

  if (!roles.includes(auth.session.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "You don't have access to this" },
        { status: 403 }
      ),
    };
  }
  return auth;
}

export const requireAdmin = () => requireRole("ADMIN");
export const requireStaff = () => requireRole("ADMIN", "CASHIER");