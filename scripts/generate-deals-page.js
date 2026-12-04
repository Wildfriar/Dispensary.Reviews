// /deals/ — operator-submitted weekly deals board.
// Static page + submission form. Submissions POST to /api/deals (server-side wired
// to Supabase free tier; dark until SUPABASE_URL is set).
const fs = require('fs');
const path = require('path');

const SITE = 'https://www.dispensary.reviews';

const CSS = `:root{--ink:#333121;--teal:#026873;--navy:#023E73;--gold:#FFBE0B;--gray7:#374151;--line:#e5e7eb}*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:16px/1.65 Inter,system-ui,sans-serif}a{color:var(--teal)}.top{position:sticky;top:0;background:#fff;border-bottom:1px solid var(--line);padding:16px 24px;display:flex;align-items:center;justify-content:space-between;z-index:10}.logo{display:flex;align-items:center;gap:10px;font:700 20px Inter;color:var(--ink);text-decoration:none}.logo svg{width:32px;height:32px}.logo small{display:block;font:500 9.5px Inter;letter-spacing:.53em;color:var(--gray7)}.nav{display:flex;gap:22px;font:500 14px Inter}.nav a{color:var(--ink);text-decoration:none}.wrap{max-width:1140px;margin:0 auto;padding:0 24px}.breadcrumb{font-size:13px;color:var(--gray7);margin:28px 0 14px}.kick{font:600 12px Inter;color:var(--teal);letter-spacing:.14em;text-transform:uppercase;margin:0 0 6px}h1{font:800 clamp(34px,4.4vw,52px)/1.05 Inter;margin:0 0 10px;letter-spacing:-.02em}.lede{font:500 17px/1.55 Inter;color:var(--gray7);margin:0 0 32px;max-width:720px}
.filters{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 20px}.chip{background:#fff;border:1px solid var(--line);color:var(--ink);padding:6px 12px;border-radius:999px;cursor:pointer;font:600 12px Inter}.chip.on{background:var(--teal);color:#fff;border-color:var(--teal)}
.deals{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px;margin:0 0 50px}
.deal{border:1px solid var(--line);border-radius:14px;padding:18px 20px;background:#fff;position:relative}
.deal .pct{position:absolute;top:14px;right:14px;background:var(--gold);color:#1a1300;font:800 13px Inter;padding:4px 10px;border-radius:999px}
.deal h3{margin:0 0 4px;font:700 17px Inter;color:var(--navy)}
.deal .biz{font:600 13px Inter;color:var(--teal);margin:0 0 10px}
.deal p{margin:0 0 10px;font-size:14px;line-height:1.55;color:var(--ink)}
.deal .meta{font-size:12px;color:var(--gray7);display:flex;gap:10px;flex-wrap:wrap}
.empty{background:#fafafa;border:1px dashed var(--line);border-radius:14px;padding:36px 24px;text-align:center;color:var(--gray7)}.empty b{display:block;color:var(--ink);font:700 18px Inter;margin:0 0 6px}
.submit{background:var(--navy);color:#fff;border-radius:16px;padding:28px 32px;margin:40px 0 60px}
.submit h2{margin:0 0 6px;font:700 24px Inter;color:#fff}
.submit p{color:rgba(255,255,255,.85);margin:0 0 20px;font-size:15px}
.submit form{display:grid;grid-template-columns:1fr 1fr;gap:12px 14px;max-width:760px}
.submit label{display:grid;gap:4px;font:600 11px Inter;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.75)}
.submit input,.submit select,.submit textarea{border:1px solid rgba(255,255,255,.25);border-radius:8px;padding:10px 12px;background:rgba(255,255,255,.08);color:#fff;font:500 14px Inter}
.submit input::placeholder,.submit textarea::placeholder{color:rgba(255,255,255,.5)}
.submit textarea{min-height:70px;resize:vertical;font-family:inherit}
.submit .full{grid-column:1/-1}
.submit button{background:var(--gold);color:#1a1300;border:0;padding:12px 24px;border-radius:10px;font:700 14px Inter;cursor:pointer;justify-self:start}
.submit .ok{display:none;color:#FFBE0B;font:600 14px Inter;margin-top:8px}
.submit .ok.show{display:block}
.foot{border-top:1px solid var(--line);padding:30px 24px;text-align:center;color:var(--gray7);font-size:13px;background:#fafafa}
.foot a{color:var(--gray7);text-decoration:none;margin:0 10px}
@media(max-width:700px){.wrap{padding:0 16px}h1{font-size:30px}.submit form{grid-template-columns:1fr}.submit{padding:22px}}`;

function page() {
  const canonical = `${SITE}/deals/`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cannabis Dispensary Deals — Verified Weekly Offers | Dispensary.Reviews</title>
<meta name="description" content="Weekly cannabis dispensary deals submitted by licensed operators. Free for operators to submit; verified before publishing.">
<link rel="canonical" href="${canonical}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Cannabis Dispensary Deals', url: canonical, description: 'Weekly cannabis dispensary deals submitted by licensed operators.' })}</script>
<script type="application/ld+json">${JSON.stringify({ '@context':'https://schema.org','@type':'BreadcrumbList', itemListElement:[{'@type':'ListItem',position:1,name:'Home',item:SITE+'/'},{'@type':'ListItem',position:2,name:'Deals',item:canonical}] })}</script>
<style>${CSS}</style>
</head><body>
<header class="top"><a href="/" class="logo"><svg viewBox="0 0 64 64"><rect y="6" width="58" height="58" rx="9.5" fill="#FFBE0B" stroke="#C98F00"/><path d="M64 11.8 24.6 51.8 10.4 37.1l5.2-5 9 9.4L58.9 6.8z" fill="#fff"/></svg><span><small>DISPENSARY</small>REVIEWS</span></a>
<nav class="nav"><a href="/#explore">Explore</a><a href="/laws/">Laws</a><a href="/strains/">Strains</a><a href="/deals/">Deals</a><a href="/#for-dispensaries">For Dispensaries</a></nav></header>
<main class="wrap">
<p class="breadcrumb"><a href="/">Home</a> &rsaquo; Deals</p>
<p class="kick">Weekly Operator-Submitted Offers</p>
<h1>Cannabis Dispensary Deals</h1>
<p class="lede">Verified weekly deals submitted by licensed dispensary operators. Free for operators to submit; each deal is reviewed before publishing. New submissions typically go live within one business day.</p>

<div class="filters" id="filters">
 <span class="chip on" data-f="all">All</span>
 <span class="chip" data-f="first">First-time customer</span>
 <span class="chip" data-f="daily">Daily deal</span>
 <span class="chip" data-f="bogo">BOGO</span>
 <span class="chip" data-f="bulk">Bulk / eighth</span>
 <span class="chip" data-f="senior">Senior / Veteran / Patient</span>
</div>

<div id="dealsList"><div class="empty"><b>No live deals yet.</b>Deals submitted by licensed operators appear here after review. Check back soon, or if you operate a dispensary, submit one below.</div></div>

<section class="submit" id="submit">
 <h2>Operators: submit a deal — free</h2>
 <p>Promote a current offer to Dispensary.Reviews shoppers in your market. We review submissions for licensing, review every seven days, and remove expired deals automatically.</p>
 <form id="dealForm" onsubmit="submitDeal(event)">
  <label>Dispensary name<input required name="biz" placeholder="e.g. The Green Solution"></label>
  <label>City &amp; state<input required name="loc" placeholder="Denver, CO"></label>
  <label>Deal headline<input required name="title" placeholder="20% off all eighths"></label>
  <label>Discount (%)<input type="number" name="pct" min="1" max="99" placeholder="20"></label>
  <label>Category
   <select name="cat">
    <option value="first">First-time customer</option>
    <option value="daily">Daily deal</option>
    <option value="bogo">BOGO</option>
    <option value="bulk">Bulk / eighth</option>
    <option value="senior">Senior / Veteran / Patient</option>
   </select>
  </label>
  <label>Valid through<input type="date" name="expires"></label>
  <label class="full">Deal details<textarea name="details" placeholder="Restrictions, excluded brands, patient requirements, promo code, etc."></textarea></label>
  <label>Your name<input required name="contact" placeholder="For verification only"></label>
  <label>Work email<input required type="email" name="email" placeholder="you@dispensary.com"></label>
  <div class="full">
   <button type="submit">Submit deal for review &rsaquo;</button>
   <p class="ok" id="dealOk">Thanks — we'll review your submission and publish within one business day.</p>
  </div>
 </form>
</section>

</main>
<footer class="foot"><p><a href="/">Dispensary.Reviews</a> &bull; <a href="/legal/terms/">Terms</a> &bull; <a href="/legal/privacy/">Privacy</a></p><p>&copy; 2027 Mystic Ventures, LLC &bull; Adult readers 21+</p></footer>

<script>
async function loadDeals(){
 try{
  const r=await fetch('/api/deals');if(!r.ok)throw 0;const d=await r.json();
  if(!d.enabled||!d.deals||!d.deals.length)return;
  const esc=s=>(s||'').replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
  const CAT={first:'First-time customer',daily:'Daily deal',bogo:'BOGO',bulk:'Bulk / eighth',senior:'Senior / Veteran / Patient'};
  const html='<div class="deals">'+d.deals.map(x=>'<article class="deal" data-cat="'+esc(x.cat)+'"><div class="pct">'+(x.pct?x.pct+'% OFF':'DEAL')+'</div><h3>'+esc(x.title)+'</h3><div class="biz">'+esc(x.biz)+' · '+esc(x.loc)+'</div><p>'+esc(x.details||'')+'</p><div class="meta"><span>'+esc(CAT[x.cat]||x.cat)+'</span>'+(x.expires?'<span>Valid through '+esc(x.expires)+'</span>':'')+'</div></article>').join('')+'</div>';
  document.getElementById('dealsList').innerHTML=html;
  document.querySelectorAll('[data-f]').forEach(c=>c.onclick=()=>{document.querySelectorAll('[data-f]').forEach(x=>x.classList.toggle('on',x===c));const f=c.dataset.f;document.querySelectorAll('.deal').forEach(el=>el.style.display=(f==='all'||el.dataset.cat===f)?'':'none')});
 }catch(e){}
}
async function submitDeal(e){
 e.preventDefault();const f=e.target;const d={};for(const el of f.elements)if(el.name)d[el.name]=el.value;
 try{const r=await fetch('/api/deals',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});if(!r.ok)throw 0;document.getElementById('dealOk').classList.add('show');f.reset()}catch{alert('Could not submit right now. Please email deals@dispensary.reviews.')}
}
loadDeals();
</script>
</body></html>`;
}

function render(outDir) {
  const dir = path.join(outDir, 'deals');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), page());
}

module.exports = { render };
