// Shops in hemp_cbd_listings came from smoke and vape shop lists. Only some of
// them say, in their name, category or web address, that they sell hemp or CBD.
// Those are described as hemp/CBD shops; the rest as smoke and vape shops.
const EVIDENCE = /cbd|hemp|cannab|dispensar|kannab|\bdelta[- ]?(8|9)\b|\bthc/i;
function hasHempEvidence(h) {
  return EVIDENCE.test([h.name, h.category, h.website].filter(Boolean).join(' '));
}
// Enriched = our own update added opening hours by day plus a phone or website.
// The hours that came with the import are free text and do not count.
function isEnrichedShop(h) {
  const hrs = h.hours && typeof h.hours === 'object' ? h.hours : {};
  const days = Object.keys(hrs).filter(k => /^(mon|tue|wed|thu|fri|sat|sun)/i.test(k) && hrs[k]);
  return days.length >= 3 && !!(h.phone || h.website);
}
// Whether search engines should index an imported shop. A shop left out comes
// back by itself once it is enriched: the page checks this on every request,
// the sitemap on the next data refresh.
const isIndexableShop = (h) => hasHempEvidence(h) || isEnrichedShop(h);
module.exports = { hasHempEvidence, isIndexableShop };
