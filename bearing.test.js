import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL('./data/'+name,import.meta.url),'utf8').then(JSON.parse);
const radians=n=>n*Math.PI/180;
function distance(a,b){const p=radians(a[1]),q=radians(b[1]),d=radians(b[0]-a[0]);return 2*6371008.8*Math.asin(Math.min(1,Math.sqrt(Math.sin((q-p)/2)**2+Math.cos(p)*Math.cos(q)*Math.sin(d/2)**2)));}

test('original fields and row order remain intact, with old bearings retained',async()=>{
 const [rows,old]=await Promise.all([read('Untitled.json'),read('Untitled.original.json')]);
 assert.equal(rows.length,old.length);
 rows.forEach((r,i)=>{for(const k of Object.keys(old[i]))if(k!=='bearing')assert.deepEqual(r[k],old[i][k]);assert.equal(r.bearing_original,old[i].bearing);});
});
test('500m approach schema and scalar bearing ambiguity',async()=>{
 const rows=await read('Untitled.json');
 for(const r of rows){
  assert(Array.isArray(r.bearing_simulations));
  if(r.bearing_simulations.length===1){assert.equal(Number(r.bearing),r.bearing_simulations[0].bearing);assert.equal(r.bearing_status,'calculated');}
  else{assert.equal(r.bearing,null);if(r.bearing_simulations.length>1)assert.equal(r.bearing_status,'multiple_approaches');}
  for(const a of r.bearing_simulations){assert(a.bearing>=0&&a.bearing<360);assert.equal(a.distance_before_arrival_m,500);assert(a.destination_snap_m<=50);assert(a.origin_compass_deg.every(x=>[0,45,90,135,180,225,270,315].includes(x)));}
 }
});
test('saved geometries are 500 meters long and terminate at recorded arrivals',async()=>{
 const results=await read('bearing-audit.json');
 for(const r of results){for(const a of r.approaches){
  const c=a.geometry_last_500m;assert(c.length>=2);
  const length=c.slice(1).reduce((s,p,i)=>s+distance(c[i],p),0);
  assert(Math.abs(length-500)<.5,`Length ${length} at ${r.destination}`);
  const p=a.position_500m;assert(distance(c[0],[p.longitude,p.latitude])<.05);
  assert(distance(c.at(-1),[a.snapped_destination.longitude,a.snapped_destination.latitude])<.05);
 }}
});
test('same destination coordinates use identical simulations irrespective of origin fields',async()=>{
 const rows=await read('Untitled.json');const seen=new Map();
 for(const r of rows){if(r.bearing_status==='invalid_coordinates')continue;const key=JSON.stringify([Number(r.longitude_asal),Number(r.latitude_asal)]);const value=JSON.stringify(r.bearing_simulations);if(seen.has(key))assert.equal(seen.get(key),value);else seen.set(key,value);}
});
