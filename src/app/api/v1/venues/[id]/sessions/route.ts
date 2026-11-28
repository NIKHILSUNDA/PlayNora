export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { sessionsForVenue } from "@/server/sessions";

export const GET = route(async (_req, { params }: { params: { id: string } }) => ok(await sessionsForVenue(intParam(params.id))));
