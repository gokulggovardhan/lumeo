// Pure JSON-LD builders shared across public pages. Kept framework-free (no
// React) so they're trivial to unit test and reuse from any server component.

export function buildBreadcrumbSchema(
  trail: { name: string; path: string }[],
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: `https://lumeo.in${item.path}`,
    })),
  };
}

export function buildSoftwareApplicationSchema(options: {
  name: string;
  description: string;
  path: string;
  featureList?: string[];
}) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: options.name,
    url: `https://lumeo.in${options.path}`,
    description: options.description,
    applicationCategory: "BusinessApplication",
    operatingSystem: "Any modern browser",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    ...(options.featureList ? { featureList: options.featureList } : {}),
  };
}
