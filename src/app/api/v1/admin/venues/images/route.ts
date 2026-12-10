export const dynamic = "force-dynamic";
export const runtime = "nodejs";

import { ApiError, ok, route } from "@/server/http";
import { requireAdmin } from "@/server/auth/guard";
import { storeImage } from "@/server/storage";

export const POST = route(async (req) => {
  await requireAdmin(req);
  let form: FormData;
  try { form = await req.formData(); } catch { throw new ApiError("BAD_REQUEST", "Choose an image to upload"); }
  const file = form.get("file");
  return ok({ url: await storeImage(file instanceof File ? file : null) }, 201);
});
