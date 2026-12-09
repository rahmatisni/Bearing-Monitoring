'use strict';
// ---------------------------------------------------------------------------
// Deteksi POI "Continuous Evidence" (usulan). Tidak memutuskan dari satu sampel: selama kendaraan di dalam
// radius, setiap fix posisi menambah atau mereset bukti per POI. Alert hanya bila bukti konsisten.
//  1. Di lintasan: POI dekat garis laju kendaraan sendiri (pakai heading yang dihaluskan + koordinat POI,
//     bukan bearing POI). miss = D·sin α, α = selisih heading dengan arah ke POI.
//     Lolos bila α < 90° dan salah satu: koridor (miss <= missMaxM), jauh (D > farM dan α <= farAlphaDeg),
//     atau kerucut (α <= coneDeg). Kerucut menangkap POI setelah belokan lebih awal: saat mulai menikung POI
//     sudah masuk kerucut sebelum masuk koridor. coneMode 'converge': di kerucut hanya dihitung bila miss
//     mengecil >= convergeM dibanding approachBaseM perjalanan sebelumnya (menolak jalan sejajar). coneDeg 0 = mati.
//  2. Mendekat: jarak ke POI lebih kecil dari jarak saat kendaraan approachBaseM di belakang.
//  3. Bukti: 1 dan 2 terpenuhi berturut-turut sepanjang >= evidenceM meter perjalanan.
//  4. Jalur: selama di lintasan, selisih heading vs bearing POI dirata-rata.
//     <= laneOkDeg lolos, >= laneRejectDeg jalur seberang, di antaranya zona ragu (ambiguous: 'hide' | 'show').
//     POI dengan beberapa bearing simulasi: bearing dengan rata-rata terkecil yang dipakai.
// POI tanpa bearing hanya memakai 1–3. Satu alert per lintasan radius; keluar radius mereset status POI.
// Dipakai di browser (globalThis.poiEvidence) dan di tes Node (import file ini).
// ---------------------------------------------------------------------------
(()=>{
 const R=6371008.8,rad=d=>d*Math.PI/180,deg=r=>r*180/Math.PI;
 const haversineM=(a,b)=>{const dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng),x=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.min(1,Math.sqrt(x)));};
 const bearingTo=(a,b)=>{const y=Math.sin(rad(b.lng-a.lng))*Math.cos(rad(b.lat)),x=Math.cos(rad(a.lat))*Math.sin(rad(b.lat))-Math.sin(rad(a.lat))*Math.cos(rad(b.lat))*Math.cos(rad(b.lng-a.lng));return (deg(Math.atan2(y,x))+360)%360;};
 const angleDiff=(a,b)=>Math.abs(((a-b)%360+540)%360-180);
 const circularMean=hs=>{let x=0,y=0;for(const h of hs){x+=Math.sin(rad(h));y+=Math.cos(rad(h));}return (deg(Math.atan2(x,y))+360)%360;};
 const DEFAULTS={radius:2000,headingWindowM:120,missMaxM:100,farM:1000,farAlphaDeg:8,approachBaseM:100,evidenceM:150,laneOkDeg:75,laneRejectDeg:105,ambiguous:'hide',coneDeg:30,coneMode:'plain',convergeM:10};

 function poiBearings(p){
  if(Array.isArray(p.simulations)&&p.simulations.length)return p.simulations.map(a=>Number(a.bearing)).filter(Number.isFinite);
  return Number.isFinite(p.bearing)&&!p.simulationStatus?[p.bearing]:[];
 }

 /**
  * Detektor ber-state. update(fix, pois) dipanggil tiap fix posisi berurutan;
  * fix = {lat, lng, heading}. Mengembalikan hasil per POI di dalam radius:
  * {poi, key, alert (true hanya pada fix pemicu), reason, via, distance, alpha, miss, evidence, laneMean}.
  * via (bila di lintasan): 'koridor' | 'jauh' | 'kerucut'.
  * reason: 'tanpa-heading' | 'jalan-lain' | 'menjauh' | 'mengumpulkan' | 'jalur-seberang' | 'ragu' | 'ok' | 'sudah'.
  */
 function createDetector(opts={}){
  const o={...DEFAULTS,...opts};
  let travel=0,last=null;const hist=[];// {travel, heading}
  const states=new Map();
  function update(fix,pois,keyOf=p=>p.key??p.id){
   if(last)travel+=haversineM(last,fix);last=fix;
   let h=null;
   if(Number.isFinite(fix.heading)){
    hist.push({travel,heading:fix.heading});
    while(hist.length>1&&travel-hist[0].travel>o.headingWindowM)hist.shift();
    h=circularMean(hist.map(x=>x.heading));
   }
   const out=[],seen=new Set();
   for(const p of pois){
    const key=keyOf(p),d=haversineM(fix,p);
    if(d>o.radius)continue;
    seen.add(key);
    let st=states.get(key);
    if(!st){st={claimed:false,run:0,runStart:null,dHist:[],mHist:[],laneSum:null,laneN:0};states.set(key,st);}
    st.dHist.push({travel,d});
    while(st.dHist.length>2&&travel-st.dHist[1].travel>=o.approachBaseM)st.dHist.shift();
    const r={poi:p,key,alert:false,distance:d};out.push(r);
    if(st.claimed){r.reason='sudah';continue;}
    if(h==null){r.reason='tanpa-heading';st.run=0;continue;}
    const alpha=angleDiff(h,bearingTo(fix,p)),miss=alpha<90?d*Math.sin(rad(alpha)):Infinity;
    st.mHist.push({travel,miss});
    while(st.mHist.length>2&&travel-st.mHist[1].travel>=o.approachBaseM)st.mHist.shift();
    const converging=travel-st.mHist[0].travel>=o.approachBaseM&&miss<st.mHist[0].miss-o.convergeM;
    const via=alpha>=90?null:miss<=o.missMaxM?'koridor':d>o.farM&&alpha<=o.farAlphaDeg?'jauh'
     :o.coneDeg>0&&alpha<=o.coneDeg&&(o.coneMode!=='converge'||converging)?'kerucut':null;
    const onPath=via!=null;
    const base=st.dHist[0],approaching=travel-base.travel<o.approachBaseM?true:d<base.d;
    Object.assign(r,{alpha,miss,heading:h,via});
    const bearings=poiBearings(p);
    if(onPath&&bearings.length){
     st.laneSum??=bearings.map(()=>0);
     bearings.forEach((b,i)=>{st.laneSum[i]+=angleDiff(h,b);});st.laneN++;
    }
    if(!onPath||!approaching){st.run=0;st.runStart=null;r.reason=onPath?'menjauh':'jalan-lain';continue;}
    st.runStart??=travel;st.run++;
    r.evidence=travel-st.runStart;
    if(r.evidence<o.evidenceM){r.reason='mengumpulkan';continue;}
    if(bearings.length){
     const means=st.laneSum.map(s=>s/st.laneN),i=means.indexOf(Math.min(...means));
     r.laneMean=means[i];r.bearing=bearings[i];
     if(r.laneMean>=o.laneRejectDeg){r.reason='jalur-seberang';continue;}
     if(r.laneMean>o.laneOkDeg){r.reason='ragu';if(o.ambiguous!=='show')continue;}
    }
    r.reason=r.reason==='ragu'?'ragu':'ok';
    st.claimed=true;r.alert=true;
   }
   for(const k of states.keys())if(!seen.has(k))states.delete(k); // keluar radius: POI bisa alert lagi
   return out;
  }
  return {update,options:o};
 }

 globalThis.poiEvidence={createDetector,poiBearings,angleDiff,circularMean,haversineM,bearingTo,DEFAULTS};
})();
