// Regenerates src/worlddata.js (then rebuild js/game.js, see README). Usage (from the project folder):
//   npm install --no-save world-atlas@2 world-countries@5 topojson-client@3 && node tools/gen-world.js
const tj=require('topojson-client');
const countries=require('world-countries/countries.json');
const topo=require('world-atlas/countries-50m.json');
const W=1000, LAT_TOP=84, LAT_BOT=-58, H=Math.round(W*(LAT_TOP-LAT_BOT)/360);
const px=lng=>(lng+180)/360*W, py=lat=>(LAT_TOP-lat)/(LAT_TOP-LAT_BOT)*H;
const REGION=(r,s)=>{
  if(r==='Europe')return 'europe';
  if(s==='Eastern Asia')return 'eastasia';
  if(s==='South-Eastern Asia')return 'seasia';
  if(s==='Southern Asia'||s==='Central Asia')return 'southasia';
  if(s==='Western Asia')return 'mideast';
  if(r==='Africa')return 'africa';
  if(s==='North America')return 'northamerica';
  if(s==='Central America'||s==='Caribbean')return 'caribbean';
  if(s==='South America')return 'southamerica';
  if(r==='Oceania')return 'oceania';
  return null;
};
const byNum={};countries.forEach(c=>{if(c.ccn3)byNum[String(+c.ccn3)]=c;});
const geo=tj.feature(topo,topo.objects.countries);
const paths={};
function ringArea(r){let a=0;for(let i=0;i<r.length-1;i++)a+=r[i][0]*r[i+1][1]-r[i+1][0]*r[i][1];return Math.abs(a/2);}
for(const f of geo.features){
  const c=byNum[String(+f.id)]; if(!c||!f.geometry)continue;
  const polys=f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates;
  let pr=polys.map(poly=>poly.map(r=>r.map(([x,y])=>[px(x),py(Math.max(LAT_BOT,Math.min(LAT_TOP,y)))])));
  // unwrap rings that cross the antimeridian, then draw them on both edges
  const extra=[];
  pr=pr.map(poly=>{
    let wraps=false;
    const np=poly.map(r=>{ for(let i=1;i<r.length;i++) if(Math.abs(r[i][0]-r[i-1][0])>W/2){wraps=true;break;}
      if(!wraps) return r;
      return r.map(([x,y])=>[x<W/2?x+W:x,y]); });
    if(wraps) extra.push(np.map(r=>r.map(([x,y])=>[x-W,y])));
    return np;
  });
  pr=pr.concat(extra);
  const areas=pr.map(p=>ringArea(p[0])); const max=Math.max(...areas);
  let d='';
  pr.forEach((poly,i)=>{ if(areas[i]<0.08 && areas[i]<max) return;
    poly.forEach(ring=>{ let last=null, s='';
      let lx=1e9,ly=1e9,n=0; ring.forEach(([x,y],j)=>{ if(j<ring.length-1 && Math.hypot(x-lx,y-ly)<0.7)return; lx=x;ly=y;n++; s+=(s?'L':'M')+x.toFixed(1)+','+y.toFixed(1); }); if(n<3)s='';
      if(s) d+=s+'Z'; });
  });
  paths[c.cca2]=(paths[c.cca2]||'')+d;
}
const out=[];
for(const c of countries){
  const region=REGION(c.region,c.subregion); if(!region)continue;
  const [lat,lng]=c.latlng||[0,0];
  out.push({cc:c.cca2,name:c.name.common,region,sub:c.subregion,capital:(c.capital||[])[0]||'',lat,lng,
    langs:Object.values(c.languages||{}),flag:c.flag,area:c.area||0,
    x:+px(lng).toFixed(1),y:+py(lat).toFixed(1),d:paths[c.cca2]||''});
}
const small=out.filter(o=>!o.d||o.area<2600).map(o=>o.cc);
require('fs').writeFileSync(require('path').join(__dirname,'..','src','worlddata.js'),
`// Generated from world-atlas (Natural Earth 1:50m, public domain) + world-countries (ODbL).
// Equirectangular projection, viewBox 0 0 ${W} ${H}. Do not edit by hand.
export const MAP_W=${W}, MAP_H=${H}, LAT_TOP=${LAT_TOP}, LAT_BOT=${LAT_BOT};
export const COUNTRIES=${JSON.stringify(out)};
`);
console.log(out.length,'countries; no path:',out.filter(o=>!o.d).map(o=>o.cc).join(' '),'\nsmall:',small.length);
