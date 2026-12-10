export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { one } from "@/server/db";

export const GET = async () => {
  try {
    await one("select 1");
    return Response.json({ status: "UP" }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ status: "DOWN" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
};
