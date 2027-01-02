import type { MetadataRoute } from "next";

/** Asks well-behaved crawlers to skip the API. The rest meet its rate limit. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: "/api/" } };
}
