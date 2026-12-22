import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // Crawl-waste only: APIs and same-origin runtime assets. Do NOT
      // disallow noindex HTML (/admin/, /internal/, /pdf/add, /pdf/finish,
      // /pdf-tools/<category>) — crawlers must fetch those pages to see
      // their noindex; disallowing risks URL-only indexing.
      disallow: ["/api/", "/office-runtime/", "/ocr/"],
    },
    sitemap: "https://lumeo.in/sitemap.xml",
  };
}
