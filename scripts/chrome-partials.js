// Shared site chrome HTML partials. Every routed page — static, SSR, generator-written —
// renders this same header, mobile nav and footer so the product reads as one.
// Cross-page links must be real routes (no "#anchor" cross-page hops) per the standing rule.

const LOGO_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="0" y="6" width="58" height="58" rx="9.5" fill="#FFBE0B" stroke="#C98F00" stroke-width="1"/><path d="M64 11.8 24.6 51.8 10.4 37.1l5.2-5 9 9.4L58.9 6.8z" fill="#fff"/></svg>`;
const LOGO_INNER = `<span class="sm">DISPENSARY</span><span class="bg">REVIEWS${LOGO_SVG}</span>`;

const HEAD_TAGS = `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preconnect" href="https://unpkg.com" crossorigin>
<link rel="stylesheet" href="/css/chrome.css">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23FFBE0B'/%3E%3Cpath d='M26 10 15 21 9 15' stroke='%23fff' stroke-width='3' fill='none' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E">`;

// Google Analytics 4 measurement ID. Swap "G-PLACEHOLDER" for the real
// G-XXXXXXXXXX once the GA4 property is created at analytics.google.com.
// gtag.js is loaded alongside GTM — the two coexist without conflict and
// we get direct GA4 reporting without having to wire the GA4 config tag
// inside the GTM container. When the real ID is in place, drop the
// GA4_ENABLED check and the snippet starts sending page_view events.
// 2026-12-26: analytics runs through the GTM container only (it sends to GA4 property
// G-LXEVRZ3P6J, which holds the site's data and all event tags). A second, direct gtag for
// G-2CK5R57K6D was configured here but never reached a page; it stays off so visits are
// not split across two properties or counted twice. To move properties, change the
// "Const - GA4 Measurement ID" variable inside GTM instead of re-enabling this.
const GA4_ID = 'G-PLACEHOLDER';
const GA4_ENABLED = GA4_ID && GA4_ID !== 'G-PLACEHOLDER';

const GTM_HEAD = `<!-- Google Tag Manager -->
<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-NLF2D736');</script>
<!-- End Google Tag Manager -->${GA4_ENABLED ? `
<!-- Google Analytics 4 -->
<script async src="https://www.googletagmanager.com/gtag/js?id=${GA4_ID}"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
gtag('js',new Date());gtag('config','${GA4_ID}',{anonymize_ip:true});</script>
<!-- End Google Analytics 4 -->` : ''}`;

const GTM_NOSCRIPT = `<!-- Google Tag Manager (noscript) -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-NLF2D736" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- End Google Tag Manager (noscript) -->`;

const HEADER_HTML = `<header class="top">
 <div class="wrap hbar">
  <a href="/" class="logo" aria-label="Dispensary.Reviews home">${LOGO_INNER}</a>
  <nav class="main" aria-label="Main">
   <div class="nv"><a href="/how-it-works/">How It Works</a></div>
   <div class="nv"><button type="button">Explore<svg viewBox="0 0 12 12"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button><div class="dd"><a href="/explore/">Explore All Dispensaries</a><a href="/state-laws/">Explore by State</a><a href="/guides/">City Guidebooks</a><a href="/trails/">Cannabis Trails</a></div></div>
   <div class="nv"><button type="button">Resources<svg viewBox="0 0 12 12"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></button><div class="dd"><a href="/faqs/">FAQs</a><a href="/state-laws/">Cannabis Laws by State</a><a href="/quiz/">Dispensary Match Quiz</a><a href="/how-it-works/">How It Works</a></div></div>
   <div class="nv"><a href="/for-dispensaries/">For Dispensaries</a></div>
   <div class="nv"><a href="/about/">About</a></div>
  </nav>
  <form class="hsearch" role="search" action="/explore/" method="get"><input name="q" placeholder="Search dispensaries..." aria-label="Search dispensaries"><button aria-label="Search"><svg viewBox="0 0 24 24" fill="none" stroke="#333121" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg></button></form>
  <button class="burger" type="button" aria-label="Menu" onclick="document.getElementById('mnav').classList.toggle('on')"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#333121" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
 </div>
</header>
<div class="mnav" id="mnav"><a href="/how-it-works/">How It Works</a><a href="/explore/">Explore</a><a href="/guides/">City Guidebooks</a><a href="/trails/">Cannabis Trails</a><a href="/state-laws/">Laws by State</a><a href="/faqs/">FAQs</a><a href="/for-dispensaries/">For Dispensaries</a><a href="/about/">About</a><a href="/quiz/">Quiz</a></div>`;

// States for the footer "States" block.
const FOOTER_STATES = [
  ['al','Alabama'],['ak','Alaska'],['az','Arizona'],['ar','Arkansas'],['ca','California'],
  ['co','Colorado'],['ct','Connecticut'],['de','Delaware'],['fl','Florida'],['ga','Georgia'],
  ['hi','Hawaii'],['id','Idaho'],['il','Illinois'],['in','Indiana'],['ia','Iowa'],
  ['ks','Kansas'],['ky','Kentucky'],['la','Louisiana'],['me','Maine'],['md','Maryland'],
  ['ma','Massachusetts'],['mi','Michigan'],['mn','Minnesota'],['ms','Mississippi'],['mo','Missouri'],
  ['mt','Montana'],['ne','Nebraska'],['nv','Nevada'],['nh','New Hampshire'],['nj','New Jersey'],
  ['nm','New Mexico'],['ny','New York'],['nc','North Carolina'],['nd','North Dakota'],['oh','Ohio'],
  ['ok','Oklahoma'],['or','Oregon'],['pa','Pennsylvania'],['ri','Rhode Island'],['sc','South Carolina'],
  ['sd','South Dakota'],['tn','Tennessee'],['tx','Texas'],['ut','Utah'],['vt','Vermont'],
  ['va','Virginia'],['wa','Washington'],['dc','Washington DC'],['wv','West Virginia'],['wi','Wisconsin'],['wy','Wyoming'],
];

const STATES_BLOCK = FOOTER_STATES.map(([c, n]) => `<a href="/dispensaries/${c.toLowerCase()}/">${n}</a>`).join('');

const FOOTER_HTML = `<footer class="sfoot"><div class="fin">
<div class="fblk"><h2>Navigation</h2><div class="fgrid">
 <div><h4>How it Works</h4><a href="/how-it-works/">Dispensary Types Explained</a><a href="/how-it-works/">Choosing the Right Dispensary</a></div>
 <div><h4>Explore</h4><a href="/explore/">All Dispensaries</a><a href="/state-laws/">Browse by State</a><a href="/guides/">City Guidebooks</a><a href="/trails/">Cannabis Trails</a></div>
 <div><h4>Resources</h4><a href="/faqs/">FAQs</a><a href="/state-laws/">Cannabis Laws by State</a><a href="/licensed-dispensaries-by-state/">Licensed Dispensaries by State</a><a href="/how-it-works/">How It Works</a><a href="/quiz/">Dispensary Match Quiz</a></div>
 <div><h4>About</h4><a href="/about/">Our Mission</a><a href="/about/">What is Dispensary.Reviews?</a></div>
 <div><h4>Contact</h4><a href="/for-dispensaries/">Plans &amp; Pricing</a><a href="/for-dispensaries/">Claim Your Listing</a><a href="mailto:hello@dispensary.reviews">Contact us</a></div>
</div></div>
<div class="fblk"><h2>States</h2><div class="fgrid">${STATES_BLOCK}</div></div>
<div class="fblk"><h2>Dispensary Types</h2><div class="fgrid"><a href="/type/rec/">Recreational</a><a href="/type/med/">Medical</a><a href="/type/hemp/">Hemp &amp; CBD</a></div></div>
<div class="fbot"><div style="display:flex;align-items:center;gap:14px"><a href="/" class="logo">${LOGO_INNER}</a><span>&copy; 2026 Mystic Ventures, LLC</span></div><nav><a href="/legal/privacy/">Privacy Policy</a><a href="/legal/terms/">Terms &amp; Conditions</a></nav></div>
<p class="fdis">For adults 21+ and registered patients. Listings are compiled from public records and may change; confirm details with the dispensary before visiting. Cannabis remains federally illegal outside state-legal programs. Addresses compiled from state regulators, license records and store locators; each profile shows its source.</p>
</div></footer>`;

module.exports = { HEAD_TAGS, GTM_HEAD, GTM_NOSCRIPT, HEADER_HTML, FOOTER_HTML, LOGO_INNER, LOGO_SVG };
