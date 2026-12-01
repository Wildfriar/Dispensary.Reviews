const fs=require('fs');const d3=require('d3-geo');
const cities=require('cities.json').filter(c=>c.country==='US');
const old=JSON.parse(fs.readFileSync('data.json','utf8'));const S={};old.states.forEach(s=>S[s.c]=s);
const norm=s=>s.toLowerCase().replace(/^st\.? /,'saint ').replace(/^mt\.? /,'mount ').replace(/[^a-z]/g,'');
const idx={};for(const c of cities){const k=norm(c.name)+'|'+c.admin1;if(!idx[k])idx[k]=c}
const alias={'Lutherville|MD':'Lutherville-Timonium','Manchaca|TX':'Austin','Mashantucket|CT':'Ledyard','St. Pete Beach|FL':'Saint Pete Beach','New York|NY':'New York City','Westover|WV':'Morgantown','Lewis Center|OH':'Westerville','North Logan|UT':'Logan','Bonner Springs|KS':'Bonner Springs','Little Ferry|NJ':'Little Ferry','Kingston|NJ':'Princeton','Mount Holly|NJ':'Mount Holly','Felton|DE':'Dover','Sharon|MA':'Sharon','Morenci|MI':'Morenci','Buchanan|MI':'Buchanan','Chichester|NH':'Concord','Plaistow|NH':'Haverhill','Ferguson|KY':'Somerset','Owasso|OK':'Owasso','Tomah|WI':'Tomah'};
const proj=d3.geoAlbersUsa().scale(1300).translate([487.5,305]);
const slug=s=>s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/&/g,'and').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const L=[];const miss=[];const seen={};
for(const ln of fs.readFileSync('verified.txt','utf8').split('\n')){if(!ln.trim()||ln[0]=='#')continue;
 const [st,cat,name,street,city,zip,src]=ln.split('|');const key=st+'|'+name+'|'+street;
 const cats=[...cat].map(c=>({R:'rec',M:'med',H:'hemp'}[c]));
 if(seen[key]){cats.forEach(c=>!seen[key].cats.includes(c)&&seen[key].cats.push(c));continue}
 let c=idx[norm(city)+'|'+st]||idx[norm(alias[city+'|'+st]||'')+'|'+st];
 if(!c)miss.push(city+','+st);
 const xy=c?proj([+c.lng,+c.lat]):null;
 const o={id:slug(name+'-'+city+'-'+st+'-'+street.split(' ')[0]),n:name,c:city,s:st,a:street,z:zip||'',src,cats,x:xy?+xy[0].toFixed(1):null,y:xy?+xy[1].toFixed(1):null,sel:0};
 seen[key]=o;L.push(o)}
const pos={};for(const o of L){if(o.x==null)continue;const k=o.x+','+o.y;pos[k]=(pos[k]||0)+1;if(pos[k]>1){const a=pos[k]*2.4,r=1.4+pos[k]*.45;o.x=+(o.x+Math.cos(a)*r).toFixed(1);o.y=+(o.y+Math.sin(a)*r).toFixed(1)}}
const SEL=[['Housing Works Cannabis Co.','NY'],['Zen Leaf','AZ'],["Uncle Ike's",'WA'],['Planet 13','FL'],["Callie's Apothecary",'AL'],['Nectar','OR'],['Sunnyside','IL'],['Kentucky Alternative Care','KY'],['Texas Original','TX'],['Thomas C. Slater Compassion Center','RI'],['Beehive Farmacy','UT'],['Lady Jane\'s Naturals','KS']];
for(const [n,s] of SEL){const o=L.find(l=>l.n===n&&l.s===s);if(o)o.sel=1}
const cnt={};for(const s of old.states){cnt[s.c]={rec:0,med:0,hemp:0,tot:0}}for(const l of L){cnt[l.s].tot++;l.cats.forEach(c=>cnt[l.s][c]++)}
console.log('listings',L.length,'missing geo',miss);
console.log(Object.entries(cnt).map(([k,v])=>`${k}:${S[k].st}:${v.rec}/${v.med}/${v.hemp}`).join('  '));
fs.writeFileSync('data2.json',JSON.stringify({states:old.states,listings:L}));
