// Demo preview listings: one per tier, for showing prospective dispensaries
// what each plan looks like. Unlisted: the SPA registers these for direct
// links only (#d-<id>), never in the map, search, explore lists, featured
// rows, sitemap or prerendered pages, all of which read data.js. The pages set
// robots noindex and show a "Demo preview" banner. Phone numbers use the
// reserved 555-01xx range and the website is the reserved example.com domain.
//   https://dispensary.reviews/#d-demo-claimed-preview
//   https://dispensary.reviews/#d-demo-select-preview
//   https://dispensary.reviews/#d-demo-premium-preview
(function () {
  var base = {
    n: 'Sample Dispensary', c: 'Denver', s: 'CO', a: '100 Example Street', z: '80202',
    cats: ['rec', 'med'], x: 342.8, y: 273.9, lt: 39.7392, ln: -104.9903, demo: 1,
    img: 's4', // unbranded stock interior (site/img/L/s4.jpg); demos never use Street View
  };
  var full = {
    ph: '(303) 555-0142',
    web: 'https://example.com',
    hrs: 'Mon–Sat 9am–9pm · Sun 10am–7pm',
    prod: ['Flower', 'Pre-Rolls', 'Vapes', 'Edibles', 'Concentrates', 'Tinctures', 'Topicals', 'Beverages'],
    am: ['Online Ordering', 'Curbside Pickup', 'Veteran Discount', 'ADA Accessible', 'ATM On-Site', 'First-Time Deals'],
    pay: ['Cash', 'Debit', 'ACH / Pay-by-Bank', 'Loyalty Rewards'],
    src: 'Demo listing: sample content, not a real dispensary',
  };
  function desc(tier) {
    return 'This is a sample ' + tier + ' profile. On a live listing, this space holds your own description: ' +
      'what your store is known for, your menu and brands, your team, parking and access, and what first-time ' +
      'visitors should know. Hours, phone, website, products, amenities and payment options appear below, ' +
      'and the Call button connects shoppers straight to your store.';
  }
  function merge(a, b, c) { var o = {}, k; for (k in a) o[k] = a[k]; for (k in b) o[k] = b[k]; for (k in c) o[k] = c[k]; return o; }
  window.__DEMO = [
    merge(base, {}, { id: 'demo-claimed-preview', demoTier: 'claimed' }),
    merge(base, full, { id: 'demo-select-preview', demoTier: 'select', tier: 'select', desc: desc('Select') }),
    merge(base, full, { id: 'demo-premium-preview', demoTier: 'premium', tier: 'premium', prem: 1, desc: desc('Premium') }),
  ];
})();
