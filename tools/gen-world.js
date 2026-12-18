// Regenerates src/worlddata.js (then rebuild js/game.js, see README). Usage (from the project folder):
//   npm install --no-save world-atlas@2 world-countries@5 topojson-client@3 topojson-simplify@3 && node tools/gen-world.js
// Miller cylindrical projection: straight edges (so the map can wrap across the Pacific) with far less
// sideways stretch in the north than a plain lat/long grid. The topology is simplified once, on shared
// arcs, so neighbours keep identical borders, and borders are drawn once as a single mesh (BORDERS).
const tj=require('topojson-client'), ts=require('topojson-simplify');
const countries=require('world-countries/countries.json');
let topo=require('world-atlas/countries-50m.json');
topo=ts.simplify(ts.presimplify(topo), 0.008);   // drop detail under ~0.004 square degrees, on shared arcs
const W=1000, LAT_TOP=84, LAT_BOT=-58;
const miller=lat=>1.25*Math.log(Math.tan(Math.PI/4+0.4*lat*Math.PI/180));
const K=W/(2*Math.PI), H=Math.round((miller(LAT_TOP)-miller(LAT_BOT))*K);
const px=lng=>(lng+180)/360*W, py=lat=>(miller(LAT_TOP)-miller(Math.max(LAT_BOT,Math.min(LAT_TOP,lat))))*K;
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
const f2=v=>(Math.round(v*100)/100).toString();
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
    poly.forEach(ring=>{ if(ring.length<4)return;
      d+=ring.slice(0,-1).map(([x,y],j)=>(j?'L':'M')+f2(x)+','+f2(y)).join('')+'Z'; });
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
// borders between two countries, each drawn once; lines that jump the antimeridian are split
let borders='';
for(const line of tj.mesh(topo,topo.objects.countries,(a,b)=>a!==b).coordinates){
  let prev=null;
  for(const [lng,lat] of line){ const x=px(lng), y=py(lat);
    borders+=(prev&&Math.abs(x-prev)<W/2?'L':'M')+f2(x)+','+f2(y); prev=x; }
}
const small=out.filter(o=>!o.d||o.area<2600).map(o=>o.cc);
require('fs').writeFileSync(require('path').join(__dirname,'..','src','worlddata.js'),
`// Generated from world-atlas (Natural Earth 1:50m, public domain) + world-countries (ODbL).
// Miller cylindrical projection, viewBox 0 0 ${W} ${H}. Do not edit by hand.
export const MAP_W=${W}, MAP_H=${H}, LAT_TOP=${LAT_TOP}, LAT_BOT=${LAT_BOT}, PROJECTION='miller';
export const COUNTRIES=${JSON.stringify(out)};
export const BORDERS=${JSON.stringify(borders)};
`);
console.log(out.length,'countries; no path:',out.filter(o=>!o.d).map(o=>o.cc).join(' '),'\nsmall:',small.length);
