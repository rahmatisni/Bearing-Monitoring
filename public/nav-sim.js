'use strict';
// ---------------------------------------------------------------------------
// Simulasi navigasi: rute origin -> destination (via /api/route), kendaraan virtual bergerak di sepanjang rute
// berdasarkan kecepatan tetap, total waktu tempuh, atau estimasi durasi rute per langkah (termasuk lalu lintas bila Google).
// Selama simulasi, posisi kendaraan dipakai sebagai "lokasi" (simLocation) untuk jarak di popup dan TTS.
// Memakai helper global dari app.js: $, esc, defs, distanceM, bearingBetween, roundDistance, jarakText, speechText, ttsVoice, arah.
// ---------------------------------------------------------------------------
(()=>{
 const app=window.petaApp;if(!app)return;const {map}=app;
 const nf1=new Intl.NumberFormat('id-ID',{maximumFractionDigits:1});
 const km=m=>m<1000?`${Math.round(m)} m`:`${nf1.format(m/1000)} km`;
 const hms=s=>{s=Math.max(0,Math.round(s));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return `${h}:${String(m).padStart(2,'0')}:${String(x).padStart(2,'0')}`;};
 const durText=s=>{const m=Math.round(s/60);return m<60?`${m} menit`:`${Math.floor(m/60)} jam ${m%60} menit`;};
 const clock=d=>d.toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});
 const TURN_ALERT_M=300;

 const layer=L.layerGroup().addTo(map);
 const sim={route:null,cum:[],total:0,stepStart:[],stepSpeed:[],s:0,elapsed:0,playing:false,last:0,heading:0,items:[],announced:new Set(),car:null,traveled:null,lastTrail:0};

 // ---------------- Origin / destination ----------------
 const namePoints=new Map();
 function refreshNames(){
  namePoints.clear();const list=$('simPlaces');list.replaceChildren();
  const pref={gerbang:0,restarea:1,blackspot:2};
  for(const p of [...app.pois()].filter(p=>p.category in pref).sort((a,b)=>pref[a.category]-pref[b.category])){
   const name=String(p.name||'').trim();if(!name||namePoints.has(name.toLowerCase()))continue;
   namePoints.set(name.toLowerCase(),{lat:p.lat,lng:p.lng});
   const o=document.createElement('option');o.value=name;o.label=defs[p.category].label;list.append(o);
  }
 }
 // Nama gerbang/rest area dari data dipakai langsung; selain itu teks dikirim ke server (Google / Nominatim).
 const resolve=text=>{const t=text.trim(),hit=namePoints.get(t.toLowerCase());return hit?`${hit.lat},${hit.lng}`:t;};
 // pickTarget: elemen input yang diisi saat peta diklik (asal, tujuan, atau salah satu waypoint).
 let pickTarget=null;
 function startPick(input,label){pickTarget=input;map.getContainer().style.cursor='crosshair';setStatus(`Klik peta untuk memilih titik ${label}…`);}
 map.on('click',e=>{if(!pickTarget)return;pickTarget.value=`${e.latlng.lat.toFixed(6)},${e.latlng.lng.toFixed(6)}`;pickTarget=null;map.getContainer().style.cursor='';setStatus('Titik dipilih. Klik "Hitung rute".');});
 $('simPickOrigin').onclick=()=>startPick($('simOrigin'),'asal');$('simPickDest').onclick=()=>startPick($('simDest'),'tujuan');
 // ---------------- Waypoint (opsional, dilewati berurutan dari atas ke bawah) ----------------
 const MAX_WP=10;
 const wpInputs=()=>[...$('simWaypoints').querySelectorAll('input')];
 function renumberWps(){
  $('simWaypoints').querySelectorAll('.sim-wp').forEach((row,i,all)=>{
   row.querySelector('.sim-wp-no').textContent=String(i+1);row.querySelector('input').setAttribute('aria-label','Waypoint '+(i+1));
   row.querySelector('[data-act=up]').disabled=i===0;row.querySelector('[data-act=down]').disabled=i===all.length-1;
  });
  $('simAddWp').disabled=wpInputs().length>=MAX_WP;
 }
 function addWaypoint(value='',focus=true){
  if(wpInputs().length>=MAX_WP)return null;
  const row=document.createElement('div');row.className='sim-row sim-wp';
  row.innerHTML='<span class="sim-wp-no"></span><input list="simPlaces" placeholder="Nama tempat atau lat,lng" autocomplete="off">'+
   '<button type="button" data-act="pick" title="Pilih waypoint di peta" aria-label="Pilih waypoint di peta">📍</button>'+
   '<button type="button" data-act="up" title="Naikkan urutan" aria-label="Naikkan urutan">↑</button>'+
   '<button type="button" data-act="down" title="Turunkan urutan" aria-label="Turunkan urutan">↓</button>'+
   '<button type="button" data-act="del" title="Hapus waypoint" aria-label="Hapus waypoint">✕</button>';
  const input=row.querySelector('input');input.value=value;input.onkeydown=e=>{if(e.key==='Enter')loadRoute();};
  row.onclick=e=>{
   const act=e.target.closest('button')?.dataset.act;if(!act)return;
   if(act==='pick')startPick(input,'waypoint '+row.querySelector('.sim-wp-no').textContent);
   else if(act==='del'){if(pickTarget===input){pickTarget=null;map.getContainer().style.cursor='';}row.remove();}
   else if(act==='up'&&row.previousElementSibling)row.previousElementSibling.before(row);
   else if(act==='down'&&row.nextElementSibling)row.nextElementSibling.after(row);
   renumberWps();
  };
  $('simWaypoints').append(row);renumberWps();if(focus)input.focus();return input;
 }
 const setWaypoints=list=>{$('simWaypoints').replaceChildren();for(const v of list)addWaypoint(v,false);renumberWps();};
 $('simAddWp').onclick=()=>addWaypoint();
 $('simMyLoc').onclick=()=>{if(myLocation)$('simOrigin').value=`${myLocation.lat.toFixed(6)},${myLocation.lng.toFixed(6)}`;else setStatus('Lokasi saya belum aktif. Centang "Tampilkan lokasi saya" dulu.','warn');};
 $('simSwap').onclick=()=>{const a=$('simOrigin').value;$('simOrigin').value=$('simDest').value;$('simDest').value=a;setWaypoints(wpInputs().map(i=>i.value).reverse());};
 const setStatus=(text,state='')=>{$('simStatus').textContent=text;$('simStatus').dataset.state=state;};

 // ---------------- Rute ----------------
 async function loadRoute(){
  const o=$('simOrigin').value.trim(),d=$('simDest').value.trim();
  if(!o||!d){setStatus('Isi asal dan tujuan (nama gerbang/tempat, atau lat,lng), atau pilih di peta.','warn');return;}
  const wps=wpInputs().map(i=>i.value.trim()).filter(Boolean);
  stop();$('simRoute').disabled=true;setStatus(wps.length?`Menghitung rute lewat ${wps.length} waypoint…`:'Menghitung rute…');
  try{
   const q=new URLSearchParams({origin:resolve(o),destination:resolve(d)});for(const w of wps)q.append('waypoint',resolve(w));
   const r=await fetch('api/route?'+q,{cache:'no-store'});
   const data=await r.json();if(!r.ok)throw Error(data.error||'HTTP '+r.status);
   setRoute(data);
  }catch(e){setStatus('Rute gagal: '+e.message,'error');}
  finally{$('simRoute').disabled=false;}
 }
 function setRoute(route){
  layer.clearLayers();sim.route=route;syncFollowBtn();
  const g=route.geometry,cum=[0];for(let i=1;i<g.length;i++)cum.push(cum[i-1]+distanceM({lat:g[i-1][0],lng:g[i-1][1]},{lat:g[i][0],lng:g[i][1]}));
  sim.cum=cum;sim.total=cum[cum.length-1];
  sim.stepStart=route.steps.map(s=>cum[Math.min(s.at,cum.length-1)]);
  // Kecepatan per langkah untuk mode "estimasi rute"; durasi langkah tanpa lalu lintas dikalikan faktor lalu lintas rute.
  const traffic=route.durationS&&route.staticDurationS?route.durationS/route.staticDurationS:1,avg=sim.total/Math.max(1,route.durationS||sim.total/16.7);
  sim.stepSpeed=route.steps.map((s,i)=>{const len=(sim.stepStart[i+1]??sim.total)-sim.stepStart[i];const v=s.durationS>0?len/(s.durationS*traffic):avg;return Number.isFinite(v)&&v>0.5?Math.min(v,55):avg;});
  L.polyline(g,{color:'#fff',weight:9,opacity:.9,interactive:false}).addTo(layer);
  L.polyline(g,{color:'#1a73e8',weight:6,opacity:.9,interactive:false}).addTo(layer);
  sim.traveled=L.polyline([],{color:'#8a9aab',weight:6,opacity:.95,interactive:false}).addTo(layer);
  const pin=(ll,text,color)=>L.marker(ll,{icon:L.divIcon({className:'sim-pin',html:`<span style="background:${color}">${text}</span>`,iconSize:[28,28],iconAnchor:[14,14]}),zIndexOffset:2000}).addTo(layer);
  sim.circle=L.circle(g[0],{radius:detectOpts().radius,interactive:false,...circleStyle()}).addTo(layer);
  sim.debug=L.layerGroup().addTo(layer);
  (route.waypoints||[]).slice(1,-1).forEach((w,i)=>pin(w,String(i+1),'#1a73e8').bindTooltip('Waypoint '+(i+1)));
  pin(g[0],'A','#138064').bindTooltip('Asal');pin(g[g.length-1],'B','#c92a2a').bindTooltip('Tujuan');
  sim.car=L.marker(g[0],{icon:L.divIcon({className:'sim-car',html:'<div class="sim-car-rot"><svg viewBox="0 0 40 40" width="40" height="40"><circle cx="20" cy="20" r="17" fill="#fff" stroke="#0002"/><path d="M20 6L29 31L20 26L11 31Z" fill="#1a73e8" stroke="#0d47a1" stroke-width="1.2" stroke-linejoin="round"/></svg></div>',iconSize:[40,40],iconAnchor:[20,20]}),zIndexOffset:4000,keyboard:false}).addTo(layer).bindTooltip('Kendaraan simulasi');
  map.fitBounds(L.latLngBounds(g),{padding:[60,60]});
  if(!$('simMinutes').dataset.touched)$('simMinutes').value=Math.max(1,Math.round((route.durationS||sim.total/22)/60));
  const prov={'google-routes':'Google Routes API','google-directions':'Google Directions API',osrm:'OSRM (OpenStreetMap)',elsewhere:'HP · GPS Mock (elsewhere)'}[route.provider]||route.provider;
  $('simSummary').innerHTML=`<b>${km(sim.total)}</b> · estimasi <b>${durText(route.durationS||0)}</b>${route.staticDurationS&&route.durationS>route.staticDurationS*1.05?` <small>(lancar ${durText(route.staticDurationS)})</small>`:''}<br><small>${esc(prov)}${route.cached?' · cache':''} · ${route.steps.length} langkah${(route.waypoints||[]).length>2?` · ${route.waypoints.length-2} waypoint`:''}</small>${(route.warnings||[]).map(w=>`<br><small class="warn">${esc(w)}</small>`).join('')}`;
  $('simPanel').hidden=false;
  computeItems();seek(0);setStatus('Rute siap. Atur mode lalu tekan Mulai.','ok');
 }
 $('simRoute').onclick=loadRoute;
 // Rute dari HP (app elsewhere): geometri + waypoint yang persis dijalankan mock, jadi web dan HP satu sumber.
 $('simPhoneRoute').onclick=async()=>{
  stop();$('simPhoneRoute').disabled=true;setStatus('Mengambil rute dari HP…');
  try{
   const r=await fetch('api/phone/route',{cache:'no-store'}),data=await r.json();if(!r.ok)throw Error(data.error||'HTTP '+r.status);
   $('simOrigin').value=data.from;$('simDest').value=data.to;$('simMode').value='phone';
   setWaypoints((data.waypoints||[]).slice(1,-1).slice(0,MAX_WP).map(([a,b])=>`${a.toFixed(6)},${b.toFixed(6)}`));
   setRoute(data);syncMode();play();
  }catch(e){setStatus('Rute HP gagal: '+e.message,'error');}
  finally{$('simPhoneRoute').disabled=false;}
 };
 for(const id of ['simOrigin','simDest'])$(id).onkeydown=e=>{if(e.key==='Enter')loadRoute();};
 $('simClear').onclick=()=>{stop();layer.clearLayers();sim.route=null;syncFollowBtn();markDetected();$('simPanel').hidden=true;$('navHud').hidden=true;simLocation=null;setStatus('Rute dihapus.');};

 // ---------------- POI di sepanjang rute ----------------
 // Kategori peringatan dipilih per kategori (checkbox). Default: semua kecuali gerbang (bisa dicentang sendiri).
 const ALERT_DEFAULT=new Set(Object.keys(defs).filter(id=>id!=='gerbang'));
 for(const id of Object.keys(defs)){
  const l=document.createElement('label');l.className='cat';
  l.innerHTML=`<input type="checkbox" value="${id}"${ALERT_DEFAULT.has(id)?' checked':''}>${badge(id)}<span>${esc(defs[id].label)}</span>`;
  $('simAlertCats').append(l);
 }
 const alertCats=()=>[...$('simAlertCats').querySelectorAll('input:checked')].map(i=>i.value);
 // Deteksi POI, dua algoritma (pilihan "Algoritma deteksi"):
 //  - potong: heading kendaraan vs bearing POI + aturan garis potong (poi-detect.js); fix pertama yang lolos.
 //  - evidence: Continuous Evidence (poi-evidence.js); alert bila POI konsisten di lintasan, mendekat, dan jalurnya cocok.
 // Dievaluasi tiap STEP_M di sepanjang rute; titik peringatan = it.along. Gerbang di titik asal/tujuan tidak diumumkan.
 // Noise heading/posisi (σ) disimulasikan deterministik per sampel, agar hasil bisa diulang dan dibandingkan.
 const STEP_M=20,GATE_END_M=150,{detect}=window.poiDetect,{createDetector}=window.poiEvidence;
 const algo=()=>$('simAlgo').value;
 const noiseRng=i=>{let a=(i+1)*2654435761>>>0;return ()=>{a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};};
 function fixAt(s){
  const pos=positionAt(s),sh=numberIn('simNoise',0,0,30),sp=numberIn('simPosNoise',0,0,50);
  if(!sh&&!sp)return pos;
  const r=noiseRng(Math.round(s/STEP_M)),g=()=>Math.sqrt(-2*Math.log(1-r()))*Math.cos(2*Math.PI*r());
  return {...pos,lat:pos.lat+g()*sp/111195,lng:pos.lng+g()*sp/(111195*Math.cos(rad(pos.lat))),heading:(pos.heading+g()*sh+360)%360};
 }
 const numberIn=(id,def,min,max)=>{const v=Number($(id).value);return Number.isFinite(v)&&$(id).value!==''?Math.min(max,Math.max(min,v)):def;};
 const detectOpts=()=>({radius:numberIn('simAlertDist',2000,10,20000),tolerance:numberIn('simTolerance',90,0,180)});
 function computeItems(){
  sim.items=[];sim.candidates=[];if(!sim.route)return renderItems();
  const g=sim.route.geometry,cats=new Set(alertCats()),o=detectOpts(),start={lat:g[0][0],lng:g[0][1]},end={lat:g[g.length-1][0],lng:g[g.length-1][1]};
  let minLat=90,maxLat=-90,minLng=180,maxLng=-180;for(const [a,b] of g){minLat=Math.min(minLat,a);maxLat=Math.max(maxLat,a);minLng=Math.min(minLng,b);maxLng=Math.max(maxLng,b);}
  const padLat=o.radius/111195,padLng=padLat/Math.cos(rad((minLat+maxLat)/2));
  sim.candidates=app.pois().filter(p=>cats.has(p.category)&&p.lat>=minLat-padLat&&p.lat<=maxLat+padLat&&p.lng>=minLng-padLng&&p.lng<=maxLng+padLng
   &&!(p.category==='gerbang'&&(distanceM(start,p)<=GATE_END_M||distanceM(end,p)<=GATE_END_M)));
  const found=new Map(),evidence=algo()==='evidence',det=evidence?createDetector({radius:o.radius,ambiguous:$('simAmbiguous').value,coneDeg:numberIn('simCone',4,0,60),coneMode:$('simConeMode').value}):null;
  sim.trace=[];
  for(let s=0;;s=Math.min(sim.total,s+STEP_M)){
   const pos=fixAt(s),dLat=o.radius/111195,dLng=dLat/Math.cos(rad(pos.lat));
   const near=sim.candidates.filter(p=>Math.abs(p.lat-pos.lat)<=dLat&&Math.abs(p.lng-pos.lng)<=dLng);
   if(evidence){
    const res=det.update(pos,near);sim.trace.push({pos,res});
    for(const r of res)if(r.alert&&!found.has(r.key))found.set(r.key,{p:r.poi,along:s,distance:r.distance,reason:r.reason});
   }else{
    sim.trace.push({pos});
    for(const p of near){if(found.has(p.key))continue;const r=detect(pos,pos.heading,p,o);if(r.ok)found.set(p.key,{p,along:s,distance:r.distance,reason:r.reason});}
   }
   if(s>=sim.total)break;
  }
  sim.items=[...found.values()].sort((a,b)=>a.along-b.along);renderItems();
 }
 function renderItems(){
  const box=$('simItems');box.replaceChildren();
  $('simItemsInfo').textContent=sim.items.length?`${sim.items.length} POI`:'';
  if(!sim.items.length){const e=document.createElement('div');e.className='empty';e.textContent=sim.route?(alertCats().length?`Tidak ada POI yang lolos deteksi (${algo()==='evidence'?'Continuous Evidence':'radius, toleransi heading, garis potong'}) di sepanjang rute.`:'Pilih minimal satu kategori peringatan.'):'Belum ada rute.';box.append(e);return;}
  for(const it of sim.items.slice(0,60)){
   const b=document.createElement('button');b.className='item'+(it.p.category==='gerbang'?' gate':'');b.type='button';
   b.innerHTML=`${badge(it.p.category)}<span class="text"><b>${esc(it.p.name)}</b><small>Terdeteksi di KM rute ${nf1.format(it.along/1000)} (${km(it.distance)}${it.reason==='sejajar'?', sejajar':it.reason==='tanpa-bearing'?', tanpa bearing':it.reason==='ragu'?', zona ragu':''}) · ${defs[it.p.category].label}${it.p.route?' · jalur '+esc(it.p.route):''}</small></span>`;
   b.onclick=()=>{seek(Math.max(0,it.along-200));};
   box.append(b);
  }
 }
 window.addEventListener('poi-edit-change',()=>{if(sim.route)draw(true);});
 window.addEventListener('pois-loaded',()=>{refreshNames();if(sim.route){computeItems();markPassed();}});
 const redetect=()=>{computeItems();markPassed();if(sim.route)draw(true);};
 for(const id of ['simAlertCats','simAlertDist','simTolerance','simAlgo','simAmbiguous','simCone','simConeMode','simNoise','simPosNoise'])$(id).onchange=redetect;
 const circleStyle=()=>{const o=numberIn('simCircleOpacity',15,0,100)/100,c=$('simCircleColor').value;$('simCircleOpacityText').textContent=Math.round(o*100)+'%';return {color:c,weight:2,opacity:Math.min(1,o+.35),fillColor:c,fillOpacity:o};};
 $('simCircleColor').oninput=$('simCircleOpacity').oninput=()=>{const st=circleStyle();sim.circle?.setStyle(st);};
 $('simLines').onchange=()=>{if(sim.route)draw(true);};

 // ---------------- Kecepatan & waktu ----------------
 const mode=()=>$('simMode').value;
 function stepIndex(s){const a=sim.stepStart;let lo=0,hi=a.length-1;while(lo<hi){const mid=(lo+hi+1)>>1;if(a[mid]<=s)lo=mid;else hi=mid-1;}return lo;}
 function speedAt(s){
  if(mode()==='speed')return Math.max(1,Number($('simSpeed').value)||80)/3.6;
  if(mode()==='time')return sim.total/(Math.max(.1,Number($('simMinutes').value)||60)*60);
  if(mode()==='phone'&&phone.speed>1)return phone.speed;
  return sim.stepSpeed[stepIndex(s)]||16.7;
 }
 // Waktu (detik simulasi) untuk menempuh s0 -> s1.
 function timeBetween(s0,s1){
  if(mode()!=='route')return (s1-s0)/speedAt(s0);
  let t=0,s=s0;while(s<s1-1e-6){const i=stepIndex(s),end=Math.min(s1,sim.stepStart[i+1]??sim.total);t+=(end-s)/speedAt(s);if(end<=s)break;s=end;}
  return t;
 }
 function advance(dt){
  while(dt>1e-6&&sim.s<sim.total){
   const v=speedAt(sim.s),i=stepIndex(sim.s),boundary=mode()==='route'?(sim.stepStart[i+1]??sim.total):sim.total;
   const ds=Math.min(v*dt,Math.max(boundary,sim.s+.01)-sim.s,sim.total-sim.s);
   sim.s+=ds;sim.elapsed+=ds/v;dt-=ds/v;
  }
 }

 // ---------------- Posisi ----------------
 function positionAt(s){
  const c=sim.cum,g=sim.route.geometry;let lo=0,hi=c.length-1;while(lo<hi-1){const mid=(lo+hi)>>1;if(c[mid]<=s)lo=mid;else hi=mid;}
  const seg=c[hi]-c[lo],t=seg>0?(s-c[lo])/seg:0;
  let a=lo,b=hi;while(b<g.length-1&&c[b]-c[a]<3)b++;while(a>0&&c[b]-c[a]<3)a--; // arah dari segmen yang tidak terlalu pendek
  return {lat:g[lo][0]+(g[hi][0]-g[lo][0])*t,lng:g[lo][1]+(g[hi][1]-g[lo][1])*t,index:lo,heading:bearingBetween({lat:g[a][0],lng:g[a][1]},{lat:g[b][0],lng:g[b][1]})};
 }
 // Warnai marker POI yang titik peringatannya sudah dilewati kendaraan.
 function markDetected(){
  const keys=sim.route?sim.items.filter(it=>it.along<=sim.s).map(it=>it.p.key):[],sig=keys.join('|');
  if(sig===sim.detectedSig)return;sim.detectedSig=sig;app.setDetected(keys);
 }
 function draw(force=false){
  const pos=positionAt(sim.s),ll=[pos.lat,pos.lng];markDetected();
  sim.car.setLatLng(ll);const rot=sim.car.getElement()?.querySelector('.sim-car-rot');if(rot)rot.style.transform=`rotate(${pos.heading}deg)`;
  simLocation={lat:pos.lat,lng:pos.lng,accuracy:0,at:Date.now(),sim:true};
  const now=performance.now();
  sim.circle.setLatLng(ll);sim.circle.setRadius(detectOpts().radius);
  if(force||now-sim.lastTrail>250){sim.lastTrail=now;sim.traveled.setLatLngs([...sim.route.geometry.slice(0,pos.index+1),ll]);drawDetection(pos);}
  if($('simFollow').checked)map.panTo(ll,{animate:false});
  hud(pos);
  $('simProgress').value=String(Math.round(sim.s/sim.total*1000));
 }
 // Visualisasi aturan deteksi untuk POI di dalam lingkaran: garis heading, garis bearing POI, titik potong (0).
 // Hijau = lolos, merah = dikecualikan (heading / garis potong).
 const offset=(p,deg,m)=>{const r=rad(deg);return [p.lat+m*Math.cos(r)/111195,p.lng+m*Math.sin(r)/(111195*Math.cos(rad(p.lat)))];};
 function drawDetection(pos){
  sim.debug.clearLayers();if(!$('simLines').checked)return;
  const o=detectOpts(),dash={weight:2,dashArray:'6 5',interactive:false};
  const t=sim.trace?.[Math.min(sim.trace.length-1,Math.floor(sim.s/STEP_M))];
  if(t)pos={...pos,lat:t.pos.lat,lng:t.pos.lng,heading:t.pos.heading}; // fix (dengan noise) yang dipakai deteksi
  L.polyline([offset(pos,pos.heading+180,o.radius),offset(pos,pos.heading,o.radius*1.5)],{...dash,color:'#0d47a1',dashArray:null}).addTo(sim.debug);
  if(t?.res){
   // Kerucut: dua garis ±coneDeg dari heading yang dihaluskan; POI di antaranya dianggap "di depan".
   const cone=numberIn('simCone',4,0,60),h=t.res.find(r=>Number.isFinite(r.heading))?.heading??pos.heading;
   if(cone>0&&algo()==='evidence')for(const sgn of [-1,1])L.polyline([[pos.lat,pos.lng],offset(pos,h+sgn*cone,o.radius)],{...dash,color:'#7048e8',dashArray:'10 6'}).addTo(sim.debug);
   return drawEvidence(pos,t.res,dash);
  }
  for(const p of sim.candidates||[]){
   if(p.key===app.editingKey)continue; // sedang diedit: pratinjau edit yang menggambar bearing-nya
   if(Math.abs(p.lat-pos.lat)>o.radius/111195*1.2)continue;
   const r=detect(pos,pos.heading,p,o);if(r.reason==='radius')continue;
   const color=r.ok?'#138064':'#c92a2a',tip=`${esc(p.name)}: ${r.ok?'lolos':'dikecualikan'} (${{heading:'selisih heading > toleransi',potong:'POI di belakang titik potong',sejajar:'sejajar, tanpa garis potong','tanpa-bearing':'tanpa bearing',ok:'di depan titik potong'}[r.reason]||r.reason})`;
   if(r.bearing===undefined){L.polyline([[pos.lat,pos.lng],[p.lat,p.lng]],{...dash,color}).bindTooltip(tip).addTo(sim.debug);continue;}
   const cross=r.detail?.cross,head=offset(p,r.bearing,Math.max(80,o.radius*.25));
   L.polyline(cross?[[cross.lat,cross.lng],[p.lat,p.lng],head]:[[p.lat,p.lng],head],{...dash,color,dashArray:null,weight:3}).bindTooltip(tip).addTo(sim.debug);
   if(cross)L.circleMarker([cross.lat,cross.lng],{radius:5,color,weight:2,fillColor:'#fff',fillOpacity:1}).bindTooltip(`Titik potong (0) · ${esc(p.name)} · ${km(Math.abs(r.detail.along))} ${r.detail.along>=0?'di depan':'di belakang'} menurut bearing`).addTo(sim.debug);
  }
 }
 // Visualisasi Continuous Evidence: garis kendaraan -> POI. Hijau = alert/sudah, kuning = mengumpulkan bukti,
 // oranye = zona ragu, merah = ditolak (jalan lain, menjauh, jalur seberang).
 const EVIDENCE_TEXT={ok:'alert',sudah:'sudah alert di lintasan ini',mengumpulkan:'mengumpulkan bukti',ragu:'zona ragu','jalan-lain':'bukan di lintasan (jalan lain)',menjauh:'menjauh','jalur-seberang':'jalur seberang','tanpa-heading':'heading belum ada'};
 function drawEvidence(pos,res,dash){
  for(const r of res){
   if(r.poi.key===app.editingKey)continue;
   const color={ok:'#138064',sudah:'#138064',mengumpulkan:'#d9a400',ragu:'#e8590c'}[r.reason]||'#c92a2a';
   const f=v=>Number.isFinite(v)?Math.round(v):'–';
   const tip=`${esc(r.poi.name)}: ${EVIDENCE_TEXT[r.reason]||r.reason}${r.via?` · lewat ${r.via}`:''}<br>D ${km(r.distance)} · α ${f(r.alpha)}° · miss ${f(r.miss)} m`+
    (r.evidence!=null?` · bukti ${f(r.evidence)} m`:'')+(r.laneMean!=null?` · selisih bearing rata-rata ${f(r.laneMean)}°`:'');
   L.polyline([[pos.lat,pos.lng],[r.poi.lat,r.poi.lng]],{...dash,color,dashArray:r.reason==='mengumpulkan'?'2 6':dash.dashArray,weight:3}).bindTooltip(tip).addTo(sim.debug);
  }
 }
 function hud(pos){
  const remainingS=timeBetween(sim.s,sim.total),dep=departure();
  const i=stepIndex(sim.s),next=sim.route.steps[i+1],nextAt=sim.stepStart[i+1];
  $('hudInstr').textContent=next?next.instruction||'Lanjutkan':'Menuju tujuan';
  $('hudDist').textContent=next?km(nextAt-sim.s):km(sim.total-sim.s);
  const ev=sim.items.find(it=>it.along>sim.s);
  $('hudNext').innerHTML=ev?`${badge(ev.p.category)}<span>${esc(ev.p.name)} · terdeteksi dalam <b>${km(ev.along-sim.s)}</b></span>`:'<span>Tidak ada POI di depan</span>';
  $('hudNext').hidden=false;
  $('hudStats').textContent=`${Math.round(speedAt(sim.s)*3.6)} km/jam · arah ${arah(pos.heading)[1]} · sisa ${km(sim.total-sim.s)} · tiba ${clock(new Date(dep.getTime()+(sim.elapsed+remainingS)*1000))}`;
  $('simClock').textContent=`Waktu simulasi ${hms(sim.elapsed)} / ${hms(sim.elapsed+remainingS)} · ${clock(new Date(dep.getTime()+sim.elapsed*1000))}`;
  $('navHud').hidden=false;
 }
 function departure(){const [h,m]=($('simDepart').value||'').split(':').map(Number),d=new Date();if(Number.isFinite(h)&&Number.isFinite(m))d.setHours(h,m,0,0);return d;}
 $('simDepart').value=clock(new Date()).replace('.',':');

 // ---------------- Suara ----------------
 const queue=[];let talking=false;
 function say(text){
  if(!$('simVoice').checked||!ttsSupported||!text)return;
  queue.push(text);if(queue.length>3)queue.splice(0,queue.length-3); // saat dipercepat, buang antrean lama
  if(!talking)next();
 }
 function next(){const text=queue.shift();if(!text){talking=false;return;}talking=true;const u=new SpeechSynthesisUtterance(text);u.lang='id-ID';if(ttsVoice)u.voice=ttsVoice;u.onend=u.onerror=next;speechSynthesis.speak(u);}
 function poiSpeech(p,d){
  const dist=roundDistance(d);
  if(p.event)return speechText(p.event.speech,dist);
  if(p.category==='blackspot')return `Hati-hati, ${jarakText(dist)} lagi area rawan kecelakaan${p.name?' '+p.name:''}.`;
  if(p.category==='restarea')return `${jarakText(dist)} lagi rest area ${p.name}.`;
  if(p.category==='gerbang')return `${jarakText(dist)} lagi gerbang tol ${p.name}. Siapkan kartu uang elektronik.`;
  return `${jarakText(dist)} lagi ${defs[p.category]?.label||'lokasi'} ${p.name}.`;
 }
 // Langkah "arrive" tidak dibacakan; tiba diumumkan sekali di tick().
 function checkAlerts(){
  // POI diumumkan saat kendaraan mencapai titik deteksinya; jarak yang dibacakan = haversine saat itu.
  for(const it of sim.items){const key='poi:'+it.p.key;if(it.along>sim.s||sim.announced.has(key))continue;sim.announced.add(key);say(poiSpeech(it.p,distanceM(simLocation||it.p,it.p)));flash(it.p);}
  if($('simTurns').checked)sim.route.steps.forEach((st,i)=>{const d=sim.stepStart[i]-sim.s,key='step:'+i;if(sim.announced.has(key)||d>TURN_ALERT_M||d<-50||!st.instruction||/^arrive/i.test(st.maneuver))return;sim.announced.add(key);say(i===0||d<30?st.instruction:`${jarakText(roundDistance(d))} lagi, ${st.instruction}`);});
 }
 function flash(p){const el=$('hudAlert');el.classList.toggle('gate',p.category==='gerbang');el.innerHTML=`${badge(p.category)}<span>${p.category==='gerbang'?'Gerbang tol ':''}${esc(p.name)}</span>`;el.hidden=false;clearTimeout(flash.t);flash.t=setTimeout(()=>{el.hidden=true;},6000/Math.max(1,Math.sqrt(Number($('simRate').value))));}
 // Setelah seek: yang sudah dilewati tidak diumumkan lagi.
 function markPassed(){sim.announced=new Set();for(const it of sim.items)if(it.along<sim.s)sim.announced.add('poi:'+it.p.key);sim.stepStart.forEach((a,i)=>{if(a<sim.s-50)sim.announced.add('step:'+i);});}

 // ---------------- Kontrol ----------------
 function tick(ts){
  if(!sim.playing)return;
  const dt=Math.min(.5,(ts-sim.last)/1000)*Number($('simRate').value);sim.last=ts;
  advance(dt);draw();checkAlerts();
  if(sim.s>=sim.total-.01){sim.s=sim.total;draw(true);pause();say('Anda telah tiba di tujuan.');setStatus(`Tiba di tujuan · waktu tempuh ${hms(sim.elapsed)}.`,'ok');return;}
  requestAnimationFrame(tick);
 }
 // ---------------- Ikuti GPS HP ----------------
 // Posisi HP (adb dumpsys location via /api/phone) di-snap ke rute web, lalu HUD, daftar POI dan TTS berjalan seperti simulasi.
 // Paling tepat dengan "📱 Pakai rute dari HP"; dengan rute web, kalau beda dari rute HP status menampilkan jarak keluar rute.
 // Realtime: polling adb berantai (~200 ms, sama dengan interval push mock di HP) + tiap frame posisi diekstrapolasi
 // dari fix terakhir (s + kecepatan × umur fix), jadi kendaraan bergerak mulus, bukan loncat per fix.
 const POLL_MS=200,MAX_EXTRAP_S=2,phone={run:0,speed:0,t0:0,first:true,fix:null};
 function snap(p){
  const g=sim.route.geometry,c=sim.cum,kx=111195*Math.cos(rad(p.lat)),ky=111195;let best=Infinity,bs=sim.s;
  for(let i=0;i<g.length-1;i++){
   if(!phone.first&&c[i+1]<sim.s-500)continue; // maju di rute; rute yang melewati titik sama dua kali tidak loncat balik
   const ax=(g[i][1]-p.lng)*kx,ay=(g[i][0]-p.lat)*ky,dx=(g[i+1][1]-g[i][1])*kx,dy=(g[i+1][0]-g[i][0])*ky,l2=dx*dx+dy*dy;
   const t=l2?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/l2)):0,d=Math.hypot(ax+t*dx,ay+t*dy);
   if(d<best){best=d;bs=c[i]+t*(c[i+1]-c[i]);}
  }
  return {s:bs,off:best};
 }
 async function pollPhone(run){
  const sent=performance.now();
  try{
   const r=await fetch('api/phone',{cache:'no-store'}),f=await r.json();if(!r.ok)throw Error(f.error||'HTTP '+r.status);
   if(run!==phone.run)return;
   const {s,off}=snap(f),at=performance.now()-Math.min(f.ageMs??0,5000),prev=phone.fix;
   // Kecepatan dari HP (vel); kalau tidak ada, dari dua fix berurutan.
   phone.speed=f.speed??(prev&&at>prev.at?Math.max(0,(s-prev.s)/((at-prev.at)/1000)):0);
   if(!prev||s!==prev.s||at-prev.at>1000)phone.fix={s,at};
   if(phone.first){phone.first=false;sim.s=s;markPassed();}
   const stale=f.ageMs>5000,warn=off>150||stale;
   setStatus(`GPS HP (${f.provider}) · ${Math.round(phone.speed*3.6)} km/jam · ${off>150?`${km(off)} di luar rute — samakan asal/tujuan dengan rute di HP`:`di rute, KM ${nf1.format(s/1000)}`}${stale?` · data ${Math.round(f.ageMs/1000)} dtk lalu (mock berhenti?)`:''}`,warn?'warn':'ok');
  }catch(e){if(run===phone.run)setStatus('GPS HP gagal: '+e.message,'error');}
  if(run===phone.run)setTimeout(()=>pollPhone(run),Math.max(0,POLL_MS-(performance.now()-sent)));
 }
 function phoneFrame(run){
  if(run!==phone.run)return;
  const f=phone.fix;
  if(f){
   const age=Math.min(MAX_EXTRAP_S,(performance.now()-f.at)/1000),pred=Math.min(sim.total,f.s+phone.speed*age);
   // Tidak mundur karena jitter kecil (ekstrapolasi sedikit kelewatan); mundur nyata (> 30 m) tetap diikuti.
   if(pred>sim.s||pred<sim.s-30)sim.s=pred;
   sim.elapsed=(Date.now()-phone.t0)/1000;draw();checkAlerts();
   if(sim.s>=sim.total-30){pause();say('Anda telah tiba di tujuan.');setStatus('HP tiba di tujuan.','ok');return;}
  }
  requestAnimationFrame(()=>phoneFrame(run));
 }
 function play(){
  if(!sim.route)return;
  if(mode()==='phone'){
   const run=++phone.run;phone.first=true;phone.fix=null;phone.t0=sim.route.startedAt||Date.now();
   sim.playing=true;$('simPlay').textContent='❚❚ Jeda';$('simPlay').classList.add('playing');
   if($('followMe')?.checked)$('followMe').checked=false;
   setStatus('Menghubungi HP…');pollPhone(run);requestAnimationFrame(()=>phoneFrame(run));return;
  }if(sim.s>=sim.total-.01)seek(0);
  sim.playing=true;sim.last=performance.now();$('simPlay').textContent='❚❚ Jeda';$('simPlay').classList.add('playing');
  if($('followMe')?.checked)$('followMe').checked=false; // kamera mengikuti kendaraan simulasi, bukan GPS
  if(sim.s===0)checkAlerts();
  setStatus('Simulasi berjalan.','ok');requestAnimationFrame(tick);
 }
 function pause(){phone.run++;sim.playing=false;$('simPlay').textContent='▶ Mulai';$('simPlay').classList.remove('playing');}
 function stop(){pause();queue.length=0;if(talking&&ttsSupported)speechSynthesis.cancel();talking=false;if(sim.route)seek(0);}
 function seek(s){sim.s=Math.max(0,Math.min(sim.total,s));sim.elapsed=timeBetween(0,sim.s);markPassed();draw(true);}
 $('simPlay').onclick=()=>sim.playing?pause():play();
 $('simStop').onclick=()=>{stop();setStatus('Simulasi dihentikan, kembali ke asal.');};
 $('simProgress').oninput=()=>{if(sim.route)seek(sim.total*Number($('simProgress').value)/1000);};
 const syncMode=()=>{$('simSpeedRow').hidden=mode()!=='speed';$('simMinutesRow').hidden=mode()!=='time';if(sim.route){sim.elapsed=timeBetween(0,sim.s);draw(true);}};
 $('simMode').onchange=()=>{pause();syncMode();};syncMode();
 $('simMinutes').oninput=()=>{$('simMinutes').dataset.touched='1';if(sim.route&&!sim.playing)draw(true);};
 $('simSpeed').oninput=()=>{if(sim.route&&!sim.playing)draw(true);};
 // Shortcut di samping legenda: cermin dari checkbox "Kamera mengikuti kendaraan".
 function syncFollowBtn(){const b=$('followShortcut'),on=$('simFollow').checked;b.hidden=!sim.route;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));b.title=`Kamera mengikuti kendaraan: ${on?'aktif':'nonaktif'}`;}
 $('simFollow').onchange=()=>{syncFollowBtn();if($('simFollow').checked&&sim.route)draw(true);};
 $('followShortcut').onclick=()=>{$('simFollow').checked=!$('simFollow').checked;$('simFollow').onchange();};
 map.on('dragstart',()=>{if(sim.playing){$('simFollow').checked=false;syncFollowBtn();}});

 fetch('api/route-config').then(r=>r.json()).then(c=>{$('simProvider').textContent=c.google?'Rute: Google Maps (key di server)':'Rute: OSRM / OpenStreetMap (isi GOOGLE_MAPS_API_KEY di .env untuk Google)';}).catch(()=>{});
 refreshNames();
})();
