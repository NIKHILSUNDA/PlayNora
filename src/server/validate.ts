import { z, ZodTypeAny } from "zod";
import { ApiError, readJson } from "./http";

/** Validates a JSON body; the first message per field goes in fieldErrors (same shape the old API produced). */
export async function body<S extends ZodTypeAny>(req: Request, schema: S): Promise<z.infer<S>> {
  return parse(schema, await readJson(req));
}

export function parse<S extends ZodTypeAny>(schema: S, value: unknown): z.infer<S> {
  const r = schema.safeParse(value);
  if (r.success) return r.data;
  const fields: Record<string, string> = {};
  for (const issue of r.error.issues) {
    const key = issue.path.length ? String(issue.path[0]) : "body";
    if (!(key in fields)) fields[key] = issue.message;
  }
  throw new ApiError("VALIDATION_FAILED", "Validation failed", fields);
}

export const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).+$/;
export const PHONE_RULE = /^\+?[0-9]{10,15}$/;
export const emailField = z.string({ required_error: "Email is required" }).trim().min(1, "Email is required").max(254)
  .email("Enter a valid email");
export const newPasswordField = z.string({ required_error: "Password is required" })
  .min(8, "Password must be 8 to 72 characters").max(72, "Password must be 8 to 72 characters")
  .regex(PASSWORD_RULE, "Password must contain a letter and a number");
