// =========================================================================
// Dispensary.Reviews — Payment processor configuration
// =========================================================================
//
// This file connects the checkout page to whichever payment processor you
// use (Stripe, Aeropay, Authorize.net, Square, PaymentCloud, Hypur …).
// The checkout form itself doesn't care which one — it just redirects the
// buyer to the URL you set here for the plan + billing cycle they picked.
//
// HOW TO GO LIVE:
//   1. Create a hosted payment page / payment link in your processor for
//      each plan + billing cycle below (four links total).
//        Select  monthly  $15.99 / mo
//        Select  yearly   $150   / yr
//        Premium monthly  $29.99 / mo
//        Premium yearly   $250   / yr
//   2. In your processor's dashboard, set the success/return URL to:
//        https://www.dispensary.reviews/#checkout-done
//   3. Paste the four URLs into `links` below.
//   4. Set `provider` to the name you want shown to the buyer on the
//      handoff screen (e.g. 'Stripe', 'Aeropay').
//   5. Deploy. The in-page test-mode card form hides automatically once
//      any URL is set; the checkout button becomes "Continue to <Provider>".
//
// Until any link is set, checkout stays in test mode: the form validates,
// the handoff shows a "test mode" notice and nothing is charged.
// =========================================================================

window.__PAYMENT = {
  // Name of your payment processor (shown to the buyer).
  provider: '',

  // Hosted payment URLs, one per plan + billing cycle.
  // Leave any value empty to keep that combination in test mode.
  links: {
    select_m:  '',
    select_y:  '',
    premium_m: '',
    premium_y: '',
  },
};
