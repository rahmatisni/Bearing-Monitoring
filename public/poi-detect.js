'use strict';
// ---------------------------------------------------------------------------
// Deteksi POI berdasarkan posisi + heading kendaraan (skema sendiri, tanpa graph jalan):
//  1. Radius: jarak haversine kendaraan -> POI <= radius.
//  2. Heading vs bearing: selisih sudut <= toleransi (default 90°).
//  3. Garis potong: garis heading (lewat kendaraan) dipotongkan dengan garis bearing (lewat POI).
//     Titik potong = titik 0. Sumbu diukur searah bearing POI: POI diikutkan bila koordinatnya >= 0
//     (POI berada di depan titik potong menurut bearing-nya), dikecualikan bila < 0.
//     Contoh heading timur->barat (270°), POI di selatan garis heading (y negatif):
//       bearing utara (0°)   -> koordinat -y < 0 -> dikecualikan
//       bearing selatan (180°) -> koordinat +y > 0 -> diikutkan
//     Bila kedua garis (hampir) sejajar, titik potong tidak terdefinisi -> aturan 3 dilewati.
// POI tanpa bearing hanya diuji dengan aturan 1.
// Dipakai di browser (globalThis.poiDetect) dan di tes Node (import file ini).
// ---------------------------------------------------------------------------
(()=>{
 const R=6371008.8,rad=d=>d*Math.PI/180;
 function haversineM(a,b){
  const dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng);
  const x=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
  return 2*R*Math.asin(Math.min(1,Math.sqrt(x)));
 }
 const angleDiff=(a,b)=>Math.abs(((a-b)%360+540)%360-180);
 // Koordinat lokal (meter) relatif ke `o`: x ke timur, y ke utara. Cukup akurat untuk radius beberapa km.
 const local=(o,p)=>({x:rad(p.lng-o.lng)*R*Math.cos(rad(o.lat)),y:rad(p.lat-o.lat)*R});
 const unit=deg=>({x:Math.sin(rad(deg)),y:Math.cos(rad(deg))});
 const cross=(a,b)=>a.x*b.y-a.y*b.x;

 /** Bearing yang dipakai untuk POI: hasil simulasi bila ada, selain itu bearing data (bila tidak berstatus simulasi). */
 function poiBearings(p){
  if(Array.isArray(p.simulations)&&p.simulations.length)return p.simulations.map(a=>Number(a.bearing)).filter(Number.isFinite);
  return Number.isFinite(p.bearing)&&!p.simulationStatus?[p.bearing]:[];
 }

 /**
  * Evaluasi satu bearing POI terhadap kendaraan.
  * @returns {{ok, reason, diff, cross?:{lat,lng}, along?}} along = koordinat POI dari titik potong searah bearing (m).
  */
 function evaluateBearing(car,heading,p,bearing,{tolerance=90,parallelDeg=10}={}){
  const diff=angleDiff(heading,bearing);
  if(diff>tolerance)return {ok:false,reason:'heading',diff};
  const h=unit(heading),b=unit(bearing),q=local(car,p),den=cross(h,b);
  if(Math.abs(den)<Math.sin(rad(parallelDeg)))return {ok:true,reason:'sejajar',diff};
  // car + t*h = poi + s*b  ->  s = cross(q,h)/cross(h,b); POI relatif ke titik potong = -s*b.
  const t=cross(q,b)/den,s=cross(q,h)/den,along=-s;
  const x=h.x*t,y=h.y*t,k=R*Math.cos(rad(car.lat));
  const point={lat:car.lat+y/R*180/Math.PI,lng:car.lng+x/k*180/Math.PI};
  return {ok:along>=0,reason:along>=0?'ok':'potong',diff,cross:point,along};
 }

 /**
  * Deteksi satu POI. opts: {radius, tolerance=90, parallelDeg=10}.
  * @returns {{ok, distance, reason, bearing?, detail?}}
  */
 function detect(car,heading,p,opts={}){
  const distance=haversineM(car,p);
  if(distance>opts.radius)return {ok:false,distance,reason:'radius'};
  const bearings=poiBearings(p);
  if(!bearings.length||!Number.isFinite(heading))return {ok:true,distance,reason:'tanpa-bearing'};
  let first=null;
  for(const bearing of bearings){
   const detail=evaluateBearing(car,heading,p,bearing,opts);
   if(detail.ok)return {ok:true,distance,reason:detail.reason,bearing,detail};
   first??={ok:false,distance,reason:detail.reason,bearing,detail};
  }
  return first;
 }

 globalThis.poiDetect={haversineM,angleDiff,poiBearings,evaluateBearing,detect};
})();
