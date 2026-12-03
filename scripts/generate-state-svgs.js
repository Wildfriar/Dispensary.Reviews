// Generates per-state white SVG outlines for region/state tiles.
// Writes site/img/states/<CODE>.svg, scaled to fit a 200x160 viewBox.
const fs = require('fs');
const path = require('path');
const topo = require('us-atlas/states-10m.json');
const { feature } = require('topojson-client');
const { geoPath, geoMercator } = require('d3-geo');

const ANSI_TO_CODE = {
  '01':'AL','02':'AK','04':'AZ','05':'AR','06':'CA','08':'CO','09':'CT','10':'DE','11':'DC','12':'FL','13':'GA','15':'HI','16':'ID','17':'IL','18':'IN','19':'IA','20':'KS','21':'KY','22':'LA','23':'ME','24':'MD','25':'MA','26':'MI','27':'MN','28':'MS','29':'MO','30':'MT','31':'NE','32':'NV','33':'NH','34':'NJ','35':'NM','36':'NY','37':'NC','38':'ND','39':'OH','40':'OK','41':'OR','42':'PA','44':'RI','45':'SC','46':'SD','47':'TN','48':'TX','49':'UT','50':'VT','51':'VA','53':'WA','54':'WV','55':'WI','56':'WY',
};

function run() {
  const fc = feature(topo, topo.objects.states);
  const W = 200, H = 160;
  const outDir = path.join(__dirname, '..', 'site', 'img', 'states');
  fs.mkdirSync(outDir, { recursive: true });

  let count = 0;
  for (const f of fc.features) {
    const id = String(f.id).padStart(2,'0');
    const code = ANSI_TO_CODE[id];
    if (!code) continue;
    // Fit each state individually into the viewBox.
    const proj = geoMercator().fitSize([W-16, H-16], f);
    proj.translate([proj.translate()[0]+8, proj.translate()[1]+8]);
    const pathStr = geoPath(proj)(f);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" fill="none" stroke="#fff" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="${pathStr}"/></svg>`;
    fs.writeFileSync(path.join(outDir, `${code}.svg`), svg);
    count++;
  }
  console.log(`Generated ${count} state outline SVGs → site/img/states/`);
}

if (require.main === module) run();
module.exports = { run };
