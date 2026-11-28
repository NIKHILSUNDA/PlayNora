export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { intParam, ok, route } from "@/server/http";
import { venueDetail } from "@/server/venues";

export const GET = route(async (_req, { params }: { params: { id: string } }) => ok(await venueDetail(intParam(params.id))));
