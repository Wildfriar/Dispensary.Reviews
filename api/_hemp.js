// Shops in hemp_cbd_listings came from smoke and vape shop lists. Only some of
// them say, in their name, category or web address, that they sell hemp or CBD.
// Those are described as hemp/CBD shops; the rest as smoke and vape shops.
const EVIDENCE = /cbd|hemp|cannab|dispensar|kannab|\bdelta[- ]?(8|9)\b|\bthc/i;
function hasHempEvidence(h) {
  return EVIDENCE.test([h.name, h.category, h.website].filter(Boolean).join(' '));
}
module.exports = { hasHempEvidence };
