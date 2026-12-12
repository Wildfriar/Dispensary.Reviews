# Schema Audit: dispensary.reviews

Note: render.json is empty (SSL hostname mismatch on www.dispensary.reviews; no live render). Analysis is from site/index.html only.

## Detected
- Static JSON-LD @graph (lines 439-452): Organization, WebSite(+SearchAction), WebPage, FAQPage (5 Q).
- Client-side JS-injected: #ldfeat ItemList (30 featured listings), #ldpage Store (additionalType LocalBusiness) on #d-{id} hash routes only.
- city/*/index.html: one ld+json block each (not reviewed in depth).

## Findings
- CRITICAL: SSL cert does not cover www.dispensary.reviews; crawlers/validators cannot fetch the site.
- CRITICAL: Listing and ItemList schema is injected by JS and keyed to hash URLs (#d-id, #explore-xx). Fragments are not indexable URLs; Google ignores them. Needs real, crawlable per-listing and per-state URLs with server-rendered JSON-LD.
- HIGH: SearchAction target is "#search?q=" (fragment). Invalid for Google; also the sitelinks searchbox feature is retired. Point to a real search URL or remove.
- HIGH: Listing node type is Store; use a specific type (Store with additionalType is weak). No CannabisStore type exists in schema.org; use Store (or LocalBusiness) and omit unsupported claims. Missing geo, openingHoursSpecification (openingHours is string only), priceRange, aggregateRating/review. The @id and url use fragments.
- HIGH: Organization.logo is a photo (u_owner.jpg), not a logo, and is a bare string; use ImageObject, 112x112 min. sameAs only self-references; add real social profiles.
- MEDIUM: Name "Name — City, ST" is not the business name; use the plain name.
- MEDIUM: No BreadcrumbList anywhere (home > state > city > listing).
- MEDIUM: No state/city ItemList or CollectionPage on state pages; ItemList is only on homepage with fragment URLs.
- MEDIUM: Review/AggregateRating absent. Only add if real, visible, first-party reviews exist; never fabricate. Note Google ignores self-serving LocalBusiness review stars.
- LOW/INFO: FAQPage present. Google retired FAQ rich results (May 2026); no SERP benefit, AI/GEO benefit unconfirmed. Keep or remove as harmless.
- LOW: WebPage name has em dash and is fine; add dateModified, publisher. Duplicate @id types possible between #ldpage and #ldfeat (fine).
- PASS: @context https, absolute URLs, no placeholders, no deprecated types, graph @id references resolve.

## Recommendations
1. Fix SSL, then generate static pages: /{state}/, /{state}/{city}/, /dispensary/{slug}/ with server-rendered JSON-LD.
2. Per-listing JSON-LD:
{"@context":"https://schema.org","@type":"Store","@id":"https://www.dispensary.reviews/dispensary/SLUG/#store","name":"NAME","url":"https://www.dispensary.reviews/dispensary/SLUG/","telephone":"+1-...","address":{"@type":"PostalAddress","streetAddress":"...","addressLocality":"...","addressRegion":"ST","postalCode":"...","addressCountry":"US"},"geo":{"@type":"GeoCoordinates","latitude":0,"longitude":0},"openingHoursSpecification":[{"@type":"OpeningHoursSpecification","dayOfWeek":["Monday"],"opens":"09:00","closes":"21:00"}]}
(fill real data; add aggregateRating only from visible genuine reviews).
3. State/city page: CollectionPage + ItemList (absolute real URLs) + BreadcrumbList.
4. Replace SearchAction target with a real /search?q= URL or drop it.
