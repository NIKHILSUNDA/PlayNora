export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ok, route, ApiError } from "@/server/http";
import { requireUser } from "@/server/auth/guard";
import { one } from "@/server/db";
import { userDto, UserRow } from "@/server/auth/service";

export const GET = route(async (req) => {
  const u = await requireUser(req);
  const row = await one<UserRow>("select * from users where id = $1", [u.id]);
  if (!row) throw new ApiError("UNAUTHORIZED", "Account no longer exists");
  return ok(userDto(row));
});
