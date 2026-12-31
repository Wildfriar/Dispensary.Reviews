// Per-state cannabis law pages at /laws/<code>/ with full FAQPage JSON-LD.
// Written as LLM-citation bait: structured answers Google / Perplexity / ChatGPT
// can lift directly.
const fs = require('fs');
const path = require('path');

const SITE = 'https://dispensary.reviews';

// Per-state possession + consumption + tourist facts, where state law is reasonably stable.
// Rec: adult-use legal; Med: medical only; Hemp: hemp/CBD only.
const SL = {
  AL:{st:'hemp'}, AK:{st:'rec',limit:'1 oz flower / 7 g concentrate',age:21,tourist:true},
  AZ:{st:'rec',limit:'1 oz flower / 5 g concentrate',age:21,tourist:true},
  AR:{st:'med'}, CA:{st:'rec',limit:'1 oz flower / 8 g concentrate',age:21,tourist:true},
  CO:{st:'rec',limit:'2 oz flower / 8 g concentrate',age:21,tourist:true},
  CT:{st:'rec',limit:'1.5 oz flower on person; 5 oz at home',age:21,tourist:true},
  DE:{st:'rec',limit:'1 oz flower',age:21,tourist:true,note:'Retail stores rolling out through 2025–27.'},
  DC:{st:'rec',limit:'2 oz flower (home use)',age:21,tourist:true,note:'DC has no licensed retail; gifting market only.'},
  FL:{st:'med'}, GA:{st:'hemp',note:'Low-THC (under 5%) medical only.'}, HI:{st:'med'},
  ID:{st:'hemp'}, IL:{st:'rec',limit:'30 g flower (resident) / 15 g (non-resident)',age:21,tourist:true},
  IN:{st:'hemp'}, IA:{st:'med',note:'CBD/THC only, no smokable flower.'},
  KS:{st:'hemp'}, KY:{st:'med',note:'Medical legal, retail launching 2026.'},
  LA:{st:'med',note:'Medical flower and other forms legal.'},
  ME:{st:'rec',limit:'2.5 oz flower',age:21,tourist:true},
  MD:{st:'rec',limit:'1.5 oz flower / 12 g concentrate',age:21,tourist:true},
  MA:{st:'rec',limit:'1 oz flower on person; 10 oz at home',age:21,tourist:true},
  MI:{st:'rec',limit:'2.5 oz flower / 15 g concentrate',age:21,tourist:true},
  MN:{st:'rec',limit:'2 oz flower',age:21,tourist:true,note:'Retail stores rolling out through 2025–26.'},
  MS:{st:'med'}, MO:{st:'rec',limit:'3 oz flower',age:21,tourist:true},
  MT:{st:'rec',limit:'1 oz flower / 8 g concentrate',age:21,tourist:true},
  NE:{st:'hemp'}, NV:{st:'rec',limit:'1 oz flower / 3.5 g concentrate',age:21,tourist:true},
  NH:{st:'med'}, NJ:{st:'rec',limit:'1 oz flower',age:21,tourist:true},
  NM:{st:'rec',limit:'2 oz flower',age:21,tourist:true},
  NY:{st:'rec',limit:'3 oz flower / 24 g concentrate',age:21,tourist:true},
  NC:{st:'hemp'}, ND:{st:'med'}, OH:{st:'rec',limit:'2.5 oz flower',age:21,tourist:true},
  OK:{st:'med',note:'Medical card easy to obtain; adult use not legal.'},
  OR:{st:'rec',limit:'2 oz flower',age:21,tourist:true},
  PA:{st:'med'}, RI:{st:'rec',limit:'1 oz flower',age:21,tourist:true},
  SC:{st:'hemp'}, SD:{st:'med'}, TN:{st:'hemp',note:'Hemp-derived THC products legal; no medical marijuana.'},
  TX:{st:'hemp',note:'Compassionate Use Program (low-THC medical) + hemp-derived products.'},
  UT:{st:'med'}, VT:{st:'rec',limit:'1 oz flower',age:21,tourist:true},
  VA:{st:'med',note:'Possession legal; retail rolling out.'},
  WA:{st:'rec',limit:'1 oz flower / 7 g concentrate',age:21,tourist:true},
  WV:{st:'med'}, WI:{st:'hemp'}, WY:{st:'hemp'},
};

const LABEL = { rec:'Adult-use (recreational) legal', med:'Medical only', hemp:'Hemp / CBD only' };

function faqsFor(code, state) {
  const d = SL[code] || { st: 'hemp' };
  const faqs = [];

  // Q1: legal status
  const legal = d.st === 'rec'
    ? `Yes. Adult-use (recreational) cannabis is legal in ${state.n} for adults 21 and over. Medical cannabis is also legal.`
    : d.st === 'med'
    ? `Not for adult (recreational) use. ${state.n} has a medical cannabis program — a qualifying condition and a state-issued medical card are required.`
    : `No. ${state.n} has not legalized adult-use or full medical cannabis. Hemp-derived CBD products are legal under federal and state hemp rules.${d.note ? ' ' + d.note : ''}`;
  faqs.push({ q: `Is cannabis legal in ${state.n}?`, a: legal });

  // Q2: tourist
  if (d.st === 'rec') {
    faqs.push({ q: `Can tourists buy cannabis in ${state.n}?`, a: `Yes. ${state.n}'s adult-use dispensaries sell to anyone 21 or older with a valid government-issued ID — a ${state.n} ID is not required.${d.limit ? ` Non-resident purchase and possession limits apply (${d.limit.replace('(non-resident)','').replace('(resident)','').trim()}).` : ''}` });
  } else if (d.st === 'med') {
    faqs.push({ q: `Can tourists buy cannabis in ${state.n}?`, a: `Not from ${state.n} dispensaries. The ${state.n} medical program is limited to registered patients with a qualifying state-issued credential.` });
  } else {
    faqs.push({ q: `Can tourists buy cannabis in ${state.n}?`, a: `No marijuana retail is legal for tourists in ${state.n}. Hemp-derived CBD products are available at hemp retailers.` });
  }

  // Q3: possession
  if (d.limit) {
    faqs.push({ q: `What is the possession limit in ${state.n}?`, a: `${d.limit} for adults 21 or older. Higher amounts may be charged as intent-to-distribute.` });
  }

  // Q4: where to consume
  faqs.push({
    q: `Where can I legally consume cannabis in ${state.n}?`,
    a: d.st === 'rec'
      ? `On private property, with the owner's permission. Public consumption (streets, parks, sidewalks, vehicles) is prohibited, as is consumption in federally regulated spaces (airports, national parks). Some ${state.n} jurisdictions license hospitality venues for on-site consumption; a standard retail dispensary is not one of them.`
      : d.st === 'med'
      ? `Registered patients may consume at home. Public consumption is prohibited in every form, as is consumption in vehicles and federally regulated spaces.`
      : `Smokable or edible marijuana consumption is prohibited in ${state.n}.`,
  });

  // Q5: delivery
  if (d.st === 'rec') {
    faqs.push({ q: `Is cannabis delivery legal in ${state.n}?`, a: `Delivery is permitted in some ${state.n} jurisdictions by licensed operators. Check whether delivery is available in your city and whether the operator is licensed in the state.` });
  }

  // Q6: cross border
  faqs.push({
    q: `Can I take cannabis across state lines from ${state.n}?`,
    a: `No. Cannabis remains a Schedule I substance under federal law, so interstate transport — including across neighboring states that have also legalized — is a federal crime. Airports are federal jurisdiction, so TSA checkpoints and secured areas are off-limits for cannabis of any kind.`,
  });

  // Q7: medical card details
  if (d.st === 'med' || d.st === 'rec') {
    faqs.push({ q: `How does a ${state.n} medical cannabis card work?`, a: `${state.n} medical cards are issued to patients with qualifying conditions after certification by a participating physician and state registration. Card holders typically pay lower taxes than adult-use buyers and can access products or formulations limited to patients.` });
  }

  return faqs;
}

function page(code, state) {
  const d = SL[code] || { st: 'hemp' };
  const faqs = faqsFor(code, state);
  const canonical = `${SITE}/laws/${code.toLowerCase()}/`;
  const title = `${state.n} Cannabis Laws (2027) | Dispensary.Reviews`;
  const desc = `${state.n} cannabis law summary — ${LABEL[d.st]}. Possession limits, public-use rules, tourist eligibility, delivery, cross-border and medical card details.`;
  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(f => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Cannabis Laws by State', item: SITE + '/laws/' },
      { '@type': 'ListItem', position: 3, name: state.n, item: canonical },
    ],
  };
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}">
<meta name="theme-color" content="#026873"><link rel="canonical" href="${canonical}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23FFBE0B'/%3E%3Cpath d='M26 10 14 22 8 16l2-2 4 4L24 8z' fill='%23fff'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script type="application/ld+json">${JSON.stringify(faqLd)}</script>
<script type="application/ld+json">${JSON.stringify(breadcrumbLd)}</script>
<style>
:root{--ink:#333121;--teal:#026873;--navy:#023E73;--gold:#FFBE0B;--gray7:#374151;--line:#e5e7eb}
*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:16px/1.65 Inter,system-ui,sans-serif}
a{color:var(--teal)}.top{position:sticky;top:0;background:#fff;border-bottom:1px solid var(--line);padding:16px 24px;display:flex;align-items:center;justify-content:space-between;z-index:10}
.logo{display:flex;align-items:center;gap:10px;font:700 20px Inter;color:var(--ink);text-decoration:none}
.logo svg{width:32px;height:32px}.logo small{display:block;font:500 9.5px Inter;letter-spacing:.53em;color:var(--gray7)}
.nav{display:flex;gap:22px;font:500 14px Inter}.nav a{color:var(--ink);text-decoration:none}
.wrap{max-width:860px;margin:0 auto;padding:0 24px}
.breadcrumb{font-size:13px;color:var(--gray7);margin:28px 0 14px}.breadcrumb a{color:var(--gray7);text-decoration:none}
.kick{font:600 12px Inter;color:var(--teal);letter-spacing:.14em;text-transform:uppercase;margin:0 0 6px}
h1{font:800 clamp(34px,4.4vw,52px)/1.05 Inter;margin:0 0 10px;letter-spacing:-.02em}
.lede{font:500 17px/1.55 Inter;color:var(--gray7);margin:0 0 32px}
.summary{background:#eef6f7;border-left:4px solid var(--teal);border-radius:10px;padding:16px 20px;margin:0 0 28px}
.summary b{color:var(--teal);text-transform:uppercase;letter-spacing:.1em;font-size:11px;letter-spacing:.14em}
.faq{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px 22px;margin:12px 0}
.faq h3{margin:0 0 6px;font:600 16px Inter;color:var(--navy)}
.faq p{margin:0;font-size:14.5px;line-height:1.65;color:var(--ink)}
.cta{display:inline-flex;gap:8px;margin-top:22px;background:var(--gold);color:#1a1300;padding:12px 20px;border-radius:10px;font:700 14px Inter;text-decoration:none}
.foot{border-top:1px solid var(--line);padding:30px 24px;text-align:center;color:var(--gray7);font-size:13px;background:#fafafa;margin-top:60px}
.foot a{color:var(--gray7);text-decoration:none;margin:0 10px}
.disclaimer{background:#fff8e1;border-left:4px solid var(--gold);border-radius:10px;padding:14px 18px;margin:32px 0 0;font-size:13px;color:#555}
@media(max-width:760px){.wrap{padding:0 16px}h1{font-size:30px}}
</style></head><body>
<header class="top"><a href="/" class="logo"><svg viewBox="0 0 64 64"><rect y="6" width="58" height="58" rx="9.5" fill="#FFBE0B" stroke="#C98F00"/><path d="M64 11.8 24.6 51.8 10.4 37.1l5.2-5 9 9.4L58.9 6.8z" fill="#fff"/></svg><span><small>DISPENSARY</small>REVIEWS</span></a>
<nav class="nav"><a href="/#explore">Explore</a><a href="/laws/">Laws</a><a href="/for-dispensaries/">For Dispensaries</a></nav></header>
<main class="wrap">
<p class="breadcrumb"><a href="/">Home</a> &rsaquo; <a href="/laws/">Cannabis Laws</a> &rsaquo; ${state.n}</p>
<p class="kick">${state.n} · Cannabis Law 2027</p>
<h1>Cannabis Laws in ${state.n}</h1>
<p class="lede">${desc}</p>
<div class="summary"><b>Status:</b> ${LABEL[d.st]}${d.limit ? ` &nbsp;·&nbsp; <b>Possession:</b> ${d.limit}` : ''}${d.age ? ` &nbsp;·&nbsp; <b>Age:</b> ${d.age}+` : ''}</div>
${faqs.map(f => `<div class="faq"><h3>${f.q}</h3><p>${f.a}</p></div>`).join('')}
<a class="cta" href="/dispensaries/${code.toLowerCase()}/">See licensed ${state.n} dispensaries &rsaquo;</a>
<div class="disclaimer"><b>Not legal advice.</b> State cannabis law changes frequently. Confirm current rules with the state regulator (${state.n} Cannabis Control / Health Department) before relying on this summary.</div>
</main>
<footer class="foot"><p><a href="/">Dispensary.Reviews</a> &bull; <a href="/legal/terms/">Terms</a> &bull; <a href="/legal/privacy/">Privacy</a></p><p>&copy; 2027 Mystic Ventures, LLC &bull; Adult readers 21+</p></footer>
</body></html>`;
}

function indexPage(D) {
  const canonical = `${SITE}/laws/`;
  const listLd = {
    '@context': 'https://schema.org', '@type': 'ItemList',
    name: 'Cannabis Laws by U.S. State',
    numberOfItems: D.states.length,
    itemListElement: D.states.map((s, i) => ({ '@type': 'ListItem', position: i + 1, name: s.n, url: `${SITE}/laws/${s.c.toLowerCase()}/` })),
  };
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cannabis Laws by U.S. State (2027) | Dispensary.Reviews</title>
<meta name="description" content="State-by-state cannabis law summaries for 2027 — adult-use, medical, hemp-only; possession limits, tourist eligibility, delivery and cross-border rules.">
<link rel="canonical" href="${canonical}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script type="application/ld+json">${JSON.stringify(listLd)}</script>
<style>:root{--ink:#333121;--teal:#026873;--navy:#023E73;--gold:#FFBE0B;--gray7:#374151;--line:#e5e7eb}*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:16px/1.65 Inter,system-ui,sans-serif}a{color:var(--teal)}.top{position:sticky;top:0;background:#fff;border-bottom:1px solid var(--line);padding:16px 24px;display:flex;align-items:center;justify-content:space-between;z-index:10}.logo{display:flex;align-items:center;gap:10px;font:700 20px Inter;color:var(--ink);text-decoration:none}.logo svg{width:32px;height:32px}.logo small{display:block;font:500 9.5px Inter;letter-spacing:.53em;color:var(--gray7)}.nav{display:flex;gap:22px;font:500 14px Inter}.nav a{color:var(--ink);text-decoration:none}.wrap{max-width:1140px;margin:0 auto;padding:0 24px}.breadcrumb{font-size:13px;color:var(--gray7);margin:28px 0 14px}.kick{font:600 12px Inter;color:var(--teal);letter-spacing:.14em;text-transform:uppercase;margin:0 0 6px}h1{font:800 clamp(34px,4.4vw,52px)/1.05 Inter;margin:0 0 10px;letter-spacing:-.02em}.lede{font:500 17px/1.55 Inter;color:var(--gray7);margin:0 0 32px;max-width:720px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin:0 0 60px}.card{border:1px solid var(--line);border-radius:12px;padding:14px 16px;background:#fff;text-decoration:none;color:var(--ink);transition:transform .15s,box-shadow .15s}.card:hover{transform:translateY(-1px);box-shadow:0 8px 20px rgba(0,0,0,.08)}.card h3{margin:0 0 4px;font:600 16px Inter;color:var(--navy)}.card .pill{display:inline-block;font:700 10px Inter;letter-spacing:.1em;text-transform:uppercase;padding:3px 8px;border-radius:999px;margin-top:2px}.pill.rec{background:#eef6f7;color:var(--teal)}.pill.med{background:#fff8e1;color:#8a6500}.pill.hemp{background:#f1f3f0;color:#555}.foot{border-top:1px solid var(--line);padding:30px 24px;text-align:center;color:var(--gray7);font-size:13px;background:#fafafa}.foot a{color:var(--gray7);text-decoration:none;margin:0 10px}</style>
</head><body>
<header class="top"><a href="/" class="logo"><svg viewBox="0 0 64 64"><rect y="6" width="58" height="58" rx="9.5" fill="#FFBE0B" stroke="#C98F00"/><path d="M64 11.8 24.6 51.8 10.4 37.1l5.2-5 9 9.4L58.9 6.8z" fill="#fff"/></svg><span><small>DISPENSARY</small>REVIEWS</span></a>
<nav class="nav"><a href="/#explore">Explore</a><a href="/laws/">Laws</a><a href="/for-dispensaries/">For Dispensaries</a></nav></header>
<main class="wrap">
<p class="breadcrumb"><a href="/">Home</a> &rsaquo; Cannabis Laws by State</p>
<p class="kick">Research cutoff · December 2026</p>
<h1>Cannabis Laws by U.S. State</h1>
<p class="lede">State-by-state cannabis law summaries for 2027. Each page covers legal status, possession limits, public-use rules, tourist eligibility, delivery, and cross-border transport.</p>
<div class="grid">
${D.states.map(s => { const d = SL[s.c] || { st: 'hemp' }; return `<a class="card" href="/laws/${s.c.toLowerCase()}/"><h3>${s.n}</h3><span class="pill ${d.st}">${d.st === 'rec' ? 'Adult-use + Medical' : d.st === 'med' ? 'Medical only' : 'Hemp / CBD only'}</span></a>`; }).join('')}
</div>
</main>
<footer class="foot"><p><a href="/">Dispensary.Reviews</a> &bull; <a href="/legal/terms/">Terms</a> &bull; <a href="/legal/privacy/">Privacy</a></p><p>&copy; 2027 Mystic Ventures, LLC &bull; Adult readers 21+</p></footer>
</body></html>`;
}

function render(outDir, D) {
  const lawsDir = path.join(outDir, 'laws');
  fs.mkdirSync(lawsDir, { recursive: true });
  fs.writeFileSync(path.join(lawsDir, 'index.html'), indexPage(D));
  let count = 1;
  for (const s of D.states) {
    const dir = path.join(lawsDir, s.c.toLowerCase());
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), page(s.c, s));
    count++;
  }
  return { count };
}

module.exports = { render };
