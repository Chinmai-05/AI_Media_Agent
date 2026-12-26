import { timingSafeEqual } from "crypto";

export function isAuthorizedPublisherRequest(request: Request): boolean {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret || configuredSecret.length < 32) return false;

  const authorization = request.headers.get("authorization") || "";
  const expected = Buffer.from(`Bearer ${configuredSecret}`);
  const supplied = Buffer.from(authorization);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

