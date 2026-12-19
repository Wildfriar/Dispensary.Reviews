#!/usr/bin/env node
// Build-time guard: fail the build if any image reference in dist/ points to
// a file that doesn't exist on disk. Pre-existing known-broken refs are
// listed in scripts/image-refs-baseline.txt and ignored.
const fs=require('fs'), path=require('path');

const DIST=path.join(__dirname,'..','dist');
const BASELINE=path.join(__dirname,'image-refs-baseline.txt');
if(!fs.existsSync(DIST)){ console.error('dist/ not found; run build first'); process.exit(1); }

const baseline=new Set();
if(fs.existsSync(BASELINE)){
  for(const line of fs.readFileSync(BASELINE,'utf8').split(/\r?\n/)){
    const t=line.trim();
    if(t && !t.startsWith('#')) baseline.add(t);
  }
}

const missing=new Set();

function walk(d){
  for(const e of fs.readdirSync(d,{withFileTypes:true})){
    const p=path.join(d,e.name);
    if(e.isDirectory()){ walk(p); continue; }
    if(!/\.(html|js|json|css|txt)$/i.test(e.name)) continue;
    const s=fs.readFileSync(p,'utf8');
    for(const m of s.matchAll(/["'\s(=>](\/?img\/[A-Za-z0-9/_.-]+\.(?:jpg|jpeg|png|webp|avif|svg|ico|gif))/gi)){
      const ref=m[1].replace(/^\/+/,'');
      if(!fs.existsSync(path.join(DIST,ref)) && !baseline.has(ref)){
        missing.add(ref+' (in '+path.relative(DIST,p)+')');
      }
    }
    if(/\bimg\s*\(/.test(s) || /\bimg\s*:\s*['"]/.test(s)){
      for(const m of s.matchAll(/['"]([a-z]{1,2}[0-9]{1,2})['"]/g)){
        const rootPath='img/'+m[1]+'.jpg';
        const lPath='img/L/'+m[1]+'.jpg';
        if(!fs.existsSync(path.join(DIST,rootPath)) && !fs.existsSync(path.join(DIST,lPath))
           && !baseline.has(rootPath) && !baseline.has(lPath)){
          missing.add(rootPath+' OR '+lPath+' (short-code in '+path.relative(DIST,p)+')');
        }
      }
    }
  }
}
walk(DIST);
if(missing.size){
  console.error('\nFAIL — '+missing.size+' NEW broken image reference(s):');
  for(const m of [...missing].sort()) console.error(' • '+m);
  console.error('\nAdd a legacy ref to scripts/image-refs-baseline.txt, or restore the file.');
  process.exit(1);
}
console.log('OK — every image ref in dist/ resolves to a real file (or is baseline-ignored, '+baseline.size+' entries).');
