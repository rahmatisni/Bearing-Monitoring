'use strict';
// Sesi login habis: server membalas 401 + X-Login-Required pada API, jadi arahkan kembali ke halaman login.
{const nativeFetch=window.fetch.bind(window);window.fetch=async(...args)=>{const r=await nativeFetch(...args);if(r.status===401&&r.headers.get('X-Login-Required')){location.href='login';}return r;};}
const $=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const defs={
 gangguan_lalin:{label:'Gangguan lalin',color:'#e8590c',event:true,shape:'<path d="M5 21l2.6-7.2A2 2 0 0 1 9.5 12.5h13a2 2 0 0 1 1.9 1.3L27 21M4 21h24v5H4zM8 26v2.5M24 26v2.5"/><circle cx="9" cy="23.5" r=".6"/><circle cx="23" cy="23.5" r=".6"/><path d="M16 3v5M16 10.4v.1" stroke-width="2.6"/>'},
 rekayasa_lalin:{label:'Rekayasa lalin',color:'#7b3fe4',event:true,shape:'<path d="M16 29V17L8 9M8 9v7M8 9h7M16 17l8-8M24 9v7M24 9h-7"/>'},
 pemeliharaan:{label:'Pemeliharaan',color:'#b86e00',event:true,shape:'<path d="M13 4h6l6.5 21h-19L13 4zM11 11.5h10M8.8 18.5h14.4M4 28h24"/>'},
 gerbang:{label:'Gerbang',color:'#174eb6',shape:'<path d="M4 10h24M6 10v17M26 10v17M3 27h7M22 27h7M4 5h24v5H4zM12 16h12M16 13l3 3-3 3"/>'},restarea:{label:'Rest area',color:'#138064',shape:'<path d="M5 11h17v10a6 6 0 0 1-6 6h-5a6 6 0 0 1-6-6V11zM22 13h2a4 4 0 0 1 0 8h-2M4 28h23M9 4v3M15 3v4M21 4v3"/>'},blackspot:{label:'Blackspot',color:'#d74536',shape:'<path d="M16 4L30 27H2L16 4z"/><path d="M16 12v7M16 23v.5" stroke-width="3"/>'}};
function svg(type){return `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${defs[type].shape}</svg>`;}
function badge(type){return `<span class="mini-icon" style="background:${defs[type].color}">${svg(type)}</span>`;}
function error(text){$('error').textContent=text;$('error').hidden=!text;}
function uniquePois(rows){const m=new Map();for(const p of rows){const k=JSON.stringify([p.category,p.id,p.highway,p.lat,p.lng]);if(!m.has(k))m.set(k,{...p,sourceRows:1});else m.get(k).sourceRows++;}return [...m.values()];}
function locations(rows){const m=new Map();for(const p of rows){const k=JSON.stringify([p.lat,p.lng]);if(!m.has(k))m.set(k,{lat:p.lat,lng:p.lng,pois:[]});m.get(k).pois.push(p);}return [...m.values()];}
function hasBearing(p){return p.simulations.length>0||(p.bearing!==null&&!p.simulationStatus);}
// Arah mata angin 8 penjuru. Peta Leaflet selalu menghadap utara, jadi panah cukup diputar sebesar bearing.
const ARAH=[['Utara','U'],['Timur Laut','TL'],['Timur','T'],['Tenggara','TG'],['Selatan','S'],['Barat Daya','BD'],['Barat','B'],['Barat Laut','BL']];
const arah=b=>ARAH[Math.round(b/45)%8];
const withArah=b=>`${b}° (${arah(b)[0]})`;
function bearingText(p){return p.simulations.length?p.simulations.map(a=>withArah(a.bearing)).join(' / '):(p.bearing!==null&&!p.simulationStatus?withArah(p.bearing):'Belum tersedia');}
const isEvent=p=>Boolean(p.event);
// Bearing yang ditampilkan untuk POI: event & POI biasa dari field bearing; data simulasi 500 m (dataset lama) dari hasil simulasinya.
function poiBearings(p){if(p.simulations.length)return [...new Set(p.simulations.map(a=>a.bearing))];return p.bearing!==null&&!p.simulationStatus?[p.bearing]:[];}
const miniArrow=(b,size=16)=>`<svg width="${size}" height="${size}" viewBox="0 0 16 16" aria-hidden="true"><g transform="rotate(${b} 8 8)"><path d="M8 1.2L12.6 13.4L8 10.6L3.4 13.4Z" fill="currentColor"/></g></svg>`;
function compassTag(p,b=p.bearing){
 if(b===null)return `<span class="compass-tag none" style="--c:${defs[p.category].color}" title="Bearing belum tersedia untuk ruas/jalur ini">?</span>`;
 const [nama,singkat]=arah(b);
 return `<span class="compass-tag" style="--c:${defs[p.category].color}" title="${esc(defs[p.category].label)} · jalur ${esc(p.route||'—')}: ${nama} (${b}°)">${miniArrow(b)}<b class="abbr">${singkat}</b><span class="full">${nama}</span><small class="full">${b}°</small></span>`;
}
// ---------------------------------------------------------------------------
// Text to speech (Web Speech API browser). {distance} diganti jarak pilihan, seperti di aplikasi.
// ---------------------------------------------------------------------------
let myLocation=null; // {lat,lng,accuracy,at} dari Geolocation, null bila tidak aktif
let simLocation=null; // posisi kendaraan simulasi navigasi (nav-sim.js), diutamakan selama simulasi
const here=()=>simLocation||myLocation;
const hereLabel=()=>simLocation?'Posisi simulasi':'Lokasi saya';
const rad=d=>d*Math.PI/180;
function distanceM(a,b){const R=6371008.8,dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng),x=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;return 2*R*Math.asin(Math.sqrt(x));}
function bearingBetween(a,b){const y=Math.sin(rad(b.lng-a.lng))*Math.cos(rad(b.lat)),x=Math.cos(rad(a.lat))*Math.sin(rad(b.lat))-Math.sin(rad(a.lat))*Math.cos(rad(b.lat))*Math.cos(rad(b.lng-a.lng));return Math.round((Math.atan2(y,x)*180/Math.PI+360)%360)%360;}
// Dibulatkan agar enak diucapkan: 10 m di bawah 1 km, 100 m di atasnya.
const roundDistance=m=>m<1000?Math.max(10,Math.round(m/10)*10):Math.round(m/100)*100;
const TTS_DISTANCES=[200,500,1000,2000];
const jarakText=m=>m<1000?`${m} meter`:`${(m/1000).toLocaleString('id-ID')} kilometer`;
const speechText=(template,meters)=>String(template||'').replace(/\{distance\}/g,jarakText(meters));
const ttsSupported='speechSynthesis' in window&&'SpeechSynthesisUtterance' in window;
let ttsVoice=null,ttsButton=null;
function pickVoice(){if(!ttsSupported)return;const voices=speechSynthesis.getVoices();ttsVoice=voices.find(v=>/^id([-_]|$)/i.test(v.lang))||null;}
if(ttsSupported){pickVoice();speechSynthesis.addEventListener?.('voiceschanged',pickVoice);}
function stopSpeech(){if(ttsSupported)speechSynthesis.cancel();if(ttsButton){ttsButton.textContent='▶ Putar suara';ttsButton.classList.remove('playing');ttsButton=null;}}
function speak(text,button){
 if(ttsButton===button){stopSpeech();return;} // klik lagi = stop
 stopSpeech();
 const u=new SpeechSynthesisUtterance(text);u.lang='id-ID';u.rate=1;if(ttsVoice)u.voice=ttsVoice;
 u.onend=u.onerror=()=>{if(ttsButton===button)stopSpeech();};
 ttsButton=button;button.textContent='■ Stop';button.classList.add('playing');
 speechSynthesis.speak(u);
}
function ttsBlock(p){
 const box=document.createElement('div');box.className='tts';
 const head=document.createElement('div');head.className='tts-head';
 const title=document.createElement('b');title.textContent='Text to speech';
 const select=document.createElement('select');select.setAttribute('aria-label','Jarak {distance}');
 const mine=here()?roundDistance(distanceM(here(),p)):null;
 if(mine!==null)select.add(new Option(`${hereLabel()} · ${jarakText(mine)}`,String(mine),true,true));
 for(const m of TTS_DISTANCES)select.add(new Option(jarakText(m),String(m),mine===null&&m===500,mine===null&&m===500));
 head.append(title,select);
 const out=document.createElement('p');out.className='tts-text';
 const render=()=>{out.textContent=speechText(p.event.speech,Number(select.value));};
 select.onchange=()=>{if(ttsButton===btn)stopSpeech();render();};render();
 const btn=document.createElement('button');btn.type='button';btn.className='tts-play';btn.textContent='▶ Putar suara';
 const note=document.createElement('small');
 if(!ttsSupported){btn.disabled=true;note.textContent='Browser ini tidak mendukung text to speech.';}
 else{btn.onclick=()=>{speak(out.textContent,btn);};note.textContent=(p.event.speechSource==='api'?'Teks dari field speech API':'Teks dibuat dengan logika buildSpeechMessage (data tanpa field speech)')+(ttsVoice?` · suara: ${ttsVoice.name}`:' · suara bahasa Indonesia tidak ditemukan, memakai suara bawaan');}
 box.append(head,out,btn,note);return box;
}
function compassDial(b,color){return `<svg class="dial" width="56" height="56" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="25" fill="#f4f7fb" stroke="#c9d6e3"/><text x="28" y="11" text-anchor="middle" font-size="8" font-weight="700" fill="#c92a2a">U</text><text x="49" y="31" text-anchor="middle" font-size="7" fill="#687b90">T</text><text x="28" y="52" text-anchor="middle" font-size="7" fill="#687b90">S</text><text x="7" y="31" text-anchor="middle" font-size="7" fill="#687b90">B</text><g transform="rotate(${b} 28 28)"><path d="M28 12L34 38L28 34L22 38Z" fill="${color}" stroke="white" stroke-width="1.2"/></g></svg>`;}
// Jenis POI yang tercentang secara default: semua kecuali gerbang.
const isDefaultCat=type=>type!=='gerbang';
const legendDetected=document.createElement('span');legendDetected.className='legend-item';legendDetected.innerHTML='<span class="mini-icon detected-swatch"></span>Terdeteksi (simulasi)';
for(const [type,def] of Object.entries(defs)){
 const label=document.createElement('label');label.className='cat';label.innerHTML=`<input type="checkbox" value="${type}"${isDefaultCat(type)?' checked':''}>${badge(type)}<span>${def.label}</span><span class="cat-count" id="count-${type}">—</span>`;$('categories').append(label);
 const span=document.createElement('span');span.className='legend-item';span.innerHTML=badge(type)+def.label;$('legendItems').append(span);
}
$('legendItems').append(legendDetected);
if(typeof L==='undefined'){error('Leaﬂet gagal dimuat. Periksa koneksi internet dan buka ulang aplikasi.');$('mapStatus').textContent='Peta belum tersedia';}else{
 const map=L.map('map',{zoomControl:false}).setView([-2,118],5);L.control.zoom({position:'bottomright'}).addTo(map);L.control.scale({imperial:false}).addTo(map);
 const base=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);
 let tileErrors=0;base.on('tileerror',()=>{if(++tileErrors===4)error('Sebagian peta dasar gagal dimuat. Periksa internet; POI tetap tersedia.');});
 const compass=L.control({position:'topright'});compass.onAdd=()=>{const el=L.DomUtil.create('div','compass');el.title='Peta menghadap utara';el.innerHTML=`<svg width="64" height="64" viewBox="0 0 64 64" aria-label="Kompas: peta menghadap utara"><circle cx="32" cy="32" r="29" fill="white" stroke="#c9d6e3"/>${[0,45,90,135,180,225,270,315].map(d=>`<line x1="32" y1="6" x2="32" y2="${d%90?9:11}" stroke="#9fb1c4" transform="rotate(${d} 32 32)"/>`).join('')}<path d="M32 13L37 32H27Z" fill="#c92a2a"/><path d="M32 51L37 32H27Z" fill="#9fb1c4"/><text x="32" y="12" text-anchor="middle" font-size="9" font-weight="800" fill="#c92a2a" dy="-1">U</text><text x="55" y="35" text-anchor="middle" font-size="8" font-weight="700" fill="#19324e">T</text><text x="32" y="60" text-anchor="middle" font-size="8" font-weight="700" fill="#19324e">S</text><text x="9" y="35" text-anchor="middle" font-size="8" font-weight="700" fill="#19324e">B</text></svg>`;return el;};compass.addTo(map);
 // Label arah: singkat (TG) saat zoom jauh, lengkap (Tenggara 130°) mulai zoom 11.
 const syncCompassTags=()=>{map.getContainer().classList.toggle('compass-full',map.getZoom()>=11);map.getContainer().classList.toggle('compass-hidden',!$('showCompass').checked);};
 map.on('popupclose',stopSpeech);
 map.on('zoomend',syncCompassTags);$('showCompass').onchange=syncCompassTags;syncCompassTags();

 // ---------------------------------------------------------------------------
 // Lokasi saya: Geolocation watchPosition, titik diperbarui setiap kali posisi berubah.
 // Browser hanya mengizinkan lokasi di HTTPS (atau localhost).
 // ---------------------------------------------------------------------------
 const meLayer=L.layerGroup().addTo(map);
 let watchId=null,meMarker=null,meCircle=null,anchor=null,heading=null,firstFix=true;
 const meIcon=L.divIcon({className:'me-icon',html:'<div class="me-wrap"><div class="me-cone" hidden></div><div class="me-pulse"></div><div class="me-dot"></div></div>',iconSize:[64,64],iconAnchor:[32,32]});
 const setLocStatus=(text,state='')=>{$('locStatus').textContent=text;$('locStatus').dataset.state=state;};
 const remember=on=>{try{localStorage.setItem('trackMe',on?'1':'0');}catch{}};
 function onFix(pos){
  const {latitude:lat,longitude:lng,accuracy,heading:gpsHeading,speed}=pos.coords,ll=L.latLng(lat,lng);
  // Arah hadap: heading GPS saat bergerak; jika tidak ada, dari perpindahan lebih dari 8 m.
  if(Number.isFinite(gpsHeading)&&speed>0.5)heading=Math.round(gpsHeading)%360;
  else if(anchor&&distanceM(anchor,{lat,lng})>8)heading=bearingBetween(anchor,{lat,lng});
  if(!anchor||distanceM(anchor,{lat,lng})>8)anchor={lat,lng};
  myLocation={lat,lng,accuracy,at:pos.timestamp};
  if(!meMarker){
   meMarker=L.marker(ll,{icon:meIcon,zIndexOffset:3000,keyboard:false}).addTo(meLayer).bindTooltip('Lokasi saya');
   meCircle=L.circle(ll,{radius:accuracy,color:'#1a73e8',weight:1,fillColor:'#1a73e8',fillOpacity:.08,interactive:false}).addTo(meLayer);
  }else{meMarker.setLatLng(ll);meCircle.setLatLng(ll).setRadius(accuracy);}
  const cone=meMarker.getElement()?.querySelector('.me-cone');
  if(cone){cone.hidden=heading===null;if(heading!==null)cone.style.transform=`rotate(${heading}deg)`;}
  if(firstFix){map.setView(ll,Math.max(map.getZoom(),15));firstFix=false;}
  else if($('followMe').checked)map.panTo(ll,{animate:true,duration:.5});
  const parts=[`±${Math.round(accuracy)} m`];
  if(Number.isFinite(speed)&&speed>0)parts.push(`${Math.round(speed*3.6)} km/jam`);
  if(heading!==null)parts.push(`arah ${arah(heading)[0]} ${heading}°`);
  parts.push('diperbarui '+new Date(pos.timestamp).toLocaleTimeString('id-ID'));
  setLocStatus(parts.join(' · ')+(accuracy>100?' · akurasi rendah (belum dari GPS)':''),accuracy>100?'warn':'ok');
 }
 function onLocError(err){
  if(err.code===1){setLocStatus('Izin lokasi ditolak. Izinkan akses lokasi untuk situs ini di pengaturan browser, lalu aktifkan lagi.','error');stopTracking();$('trackMe').checked=false;remember(false);}
  else if(err.code===2)setLocStatus('Lokasi tidak tersedia. Pastikan GPS/lokasi perangkat aktif. Tetap mencoba…','warn');
  else setLocStatus('Menunggu sinyal lokasi terlalu lama. Tetap mencoba…','warn');
 }
 function startTracking(){
  if(watchId!==null)return true;
  if(!('geolocation' in navigator)){setLocStatus('Browser ini tidak mendukung lokasi.','error');return false;}
  if(!window.isSecureContext){setLocStatus(`Lokasi hanya bisa diakses lewat HTTPS. Buka peta dengan https://${location.host}${location.pathname}`,'error');return false;}
  firstFix=true;setLocStatus('Mencari lokasi…');
  watchId=navigator.geolocation.watchPosition(onFix,onLocError,{enableHighAccuracy:true,maximumAge:2000,timeout:20000});
  return true;
 }
 function stopTracking(){
  if(watchId!==null)navigator.geolocation.clearWatch(watchId);
  watchId=null;meLayer.clearLayers();meMarker=meCircle=anchor=heading=null;myLocation=null;
 }
 $('trackMe').onchange=()=>{const on=$('trackMe').checked;remember(on);if(on){if(!startTracking())$('trackMe').checked=false;}else{stopTracking();setLocStatus('Belum aktif.');}};
 // Geser peta manual = berhenti mengikuti (bisa diaktifkan lagi lewat tombol ◎ atau checkbox).
 map.on('dragstart',()=>{if(watchId!==null&&$('followMe').checked){$('followMe').checked=false;}});
 $('followMe').onchange=()=>{if($('followMe').checked&&myLocation)map.panTo([myLocation.lat,myLocation.lng]);};
 const locate=L.control({position:'bottomright'});
 locate.onAdd=()=>{const b=L.DomUtil.create('button','locate-btn');b.type='button';b.title='Lokasi saya';b.setAttribute('aria-label','Tampilkan dan ikuti lokasi saya');b.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="8"/></svg>';
  L.DomEvent.disableClickPropagation(b);
  b.onclick=()=>{$('followMe').checked=true;if(!$('trackMe').checked){$('trackMe').checked=true;$('trackMe').onchange();}else if(myLocation)map.setView([myLocation.lat,myLocation.lng],Math.max(map.getZoom(),15));};
  return b;};
 locate.addTo(map);
 try{if(localStorage.getItem('trackMe')==='1'){$('trackMe').checked=true;$('trackMe').onchange();}}catch{}
 const markers=L.featureGroup().addTo(map),arrows=L.featureGroup().addTo(map),routes=L.featureGroup().addTo(map);
 let all=[],serverPois=[],mocks=[],shown=[],groups=[],requestNumber=0,detected=new Set(),groupMarkers=[]; // all = data server (serverPois) + POI mock (mock-poi.js)
 // Ikon event + tag arah mata angin di sebelah kanannya (satu tag per jalur/bearing berbeda).
 // POI yang sudah memicu peringatan di simulasi (petaApp.setDetected) digambar dengan warna "terdeteksi".
 const isDetected=g=>g.pois.some(p=>detected.has(p.key));
 function setDetected(keys){
  const next=new Set(keys),before=detected;detected=next;
  for(const {g,m} of groupMarkers)if(g.pois.some(p=>before.has(p.key))!==g.pois.some(p=>next.has(p.key)))m.setIcon(markerIcon(g));
 }
 function markerIcon(g){
  const types=[...new Set(g.pois.map(p=>p.category))],width=types.length*38+(types.length-1)*4,seen=new Set();
  const tags=g.pois.flatMap(p=>{const bs=poiBearings(p);return (bs.length?bs:[null]).map(b=>[p,b]);}).filter(([p,b])=>{const k=p.category+'|'+b;if(seen.has(k))return false;seen.add(k);return true;}).map(([p,b])=>compassTag(p,b)).join('');
  return L.divIcon({className:'poi-icon',html:`<div class="marker-icons" style="width:${width}px">${types.map(t=>`<span class="map-icon${isDetected(g)?' detected':''}" style="background:${defs[t].color}">${svg(t)}</span>`).join('')}${tags?`<div class="compass-tags">${tags}</div>`:''}</div>`,iconSize:[width,38],iconAnchor:[width/2,19],popupAnchor:[0,-20]});
 }
 function arrowIcon(deg,color){const size=44,c=size/2,path='M22 3 L35 36 L22 29 L9 36 Z';return L.divIcon({className:'poi-icon',html:`<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><g transform="rotate(${deg} ${c} ${c})"><path d="${path}" fill="${color}" stroke="white" stroke-width="1.6"/></g></svg>`,iconSize:[size,size],iconAnchor:[c,c]});}
 function drawRoutes(p){routes.clearLayers();for(const a of p.simulations)if(a.geometry.length>1)L.polyline(a.geometry,{color:defs[p.category].color,weight:5,opacity:.7}).addTo(routes);}
 function popup(g){
  const root=document.createElement('div');
  if(g.pois.length>1){const note=document.createElement('p');note.textContent=`${g.pois.length} POI berbagi koordinat ini. Jenis dikenali dari struktur data.`;root.append(note);}
  for(const p of g.pois){const section=document.createElement('div');section.className='popup-poi';
   if(isEvent(p)){const e=p.event,c=defs[p.category].color;
    section.innerHTML=`<div class="popup-title">${badge(p.category)}<div><b>${esc(e.jenis)}</b><br><small>${defs[p.category].label} · ID ${esc(p.id)}</small></div></div>`+
     (p.bearing!==null?`<div class="popup-compass">${compassDial(p.bearing,c)}<div><b>${arah(p.bearing)[0]}</b> · ${p.bearing}°<br><small>Arah perjalanan jalur ${esc(p.route||'—')}${e.arah?' menuju '+esc(e.arah):''}</small></div></div>`:`<div class="popup-compass none">Bearing belum tersedia untuk ruas/jalur ini.</div>`)+
     (here()?`<p class="me-distance">Jarak dari ${hereLabel().toLowerCase()}: <b>${jarakText(roundDistance(distanceM(here(),p)))}</b> (garis lurus)</p>`:'')+
     `<p>Ruas: ${esc(p.highwayName||'—')}<br>KM: ${esc(e.range||e.km||'—')}<br>Jalur: ${esc(p.route||'—')} · arah ${esc(e.arah||'—')}<br>Lajur: ${esc(e.lajur||'—')}<br>Status: ${esc(e.status||'—')}${e.dampak?'<br>Dampak: '+esc(e.dampak):''}<br>Waktu: ${esc(e.waktu||'—')}</p>`+
     (e.detail?`<p class="detail">${esc(e.detail).replace(/\n/g,'<br>')}</p>`:'');
    if(p.event.speech)section.querySelector('.popup-compass').after(ttsBlock(p));
    const note=document.createElement('small');note.textContent=p.mock?'POI mock: koordinat dan bearing diinput manual, tersimpan di browser ini saja.':`Bearing per ruas × jalur (data blackspot JID)${p.bearingSource==='tabel'?', dihitung dari tabel karena JSON tidak memuat bearing':''}; bukan arah presisi di titik kejadian.`;section.append(note);root.append(section);continue;}
   const bs=poiBearings(p),c=defs[p.category].color;
   section.innerHTML=`<div class="popup-title">${badge(p.category)}<div><b>${esc(p.name)}</b><br><small>${defs[p.category].label} · ID ${esc(p.id)}</small></div></div>`+
    (bs.length?bs.map(b=>`<div class="popup-compass">${compassDial(b,c)}<div><b>${arah(b)[0]}</b> · ${b}°<br><small>Arah perjalanan jalur ${esc(p.route||'—')}</small></div></div>`).join(''):`<div class="popup-compass none">Bearing belum tersedia untuk POI ini.</div>`)+
    (here()?`<p class="me-distance">Jarak dari ${hereLabel().toLowerCase()}: <b>${jarakText(roundDistance(distanceM(here(),p)))}</b> (garis lurus)</p>`:'')+
    `<span class="badge">${esc(p.source)}</span><p>Ruas: ${esc(p.highwayName||p.highway||'—')}<br>Arah / jalur: ${esc(p.route||'—')}<br>Koordinat: ${p.lat.toFixed(7)}, ${p.lng.toFixed(7)}</p>`;
   const note=document.createElement('small');note.textContent=p.simulations.length?'Bearing hasil simulasi, pada 500 m sebelum titik tiba.':p.simulationStatus?'Belum ada pendekatan terverifikasi.':'Bearing dari file sumber, ditampilkan pada lokasi POI; belum dihitung ulang untuk jarak 500 m.';section.append(note);
   for(const hook of popupHooks){const el=hook(p);if(el)section.append(el);} // mis. tombol edit rest area (restarea-edit.js)
   if(p.simulations.length){const btn=document.createElement('button');btn.textContent='Lihat lintasan 500 m';btn.onclick=()=>{drawRoutes(p);if(routes.getLayers().length)map.fitBounds(routes.getBounds().extend([p.lat,p.lng]),{padding:[60,60],maxZoom:17});};section.append(btn);}
   root.append(section);
  }return root;
 }
 function refreshArrows(){arrows.clearLayers();if(!$('showArrows').checked||map.getZoom()<12)return;const seen=new Set();for(const p of shown){
  // Semua POI sudah punya tag arah di samping ikon; panah di sini hanya titik 500 m sebelum tiba (dataset simulasi).
  if(p.simulations.length){for(const a of p.simulations){const key=`${a.lat},${a.lng},${a.bearing}`;if(seen.has(key))continue;seen.add(key);L.marker([a.lat,a.lng],{icon:arrowIcon(a.bearing,defs[p.category].color),title:`${p.name}: ${a.bearing}° · 500 m`}).bindPopup(`<b>${esc(p.name)}</b><p>${a.bearing}° · 500 m sebelum tiba<br>Jalan: ${esc(a.road||'—')}<br>Selisih titik tiba: ${a.snapMeters??'—'} m</p>`).on('click',()=>drawRoutes(p)).addTo(arrows);}}
 }}
 function fit(){if(groups.length){const bounds=L.latLngBounds(groups.map(g=>[g.lat,g.lng]));for(const p of shown)for(const a of p.simulations)bounds.extend([a.lat,a.lng]);map.fitBounds(bounds,{padding:[70,70],maxZoom:16});}}
 function render(autoFit=false){const cats=new Set([...$('categories').querySelectorAll('input:checked')].map(el=>el.value)),q=$('search').value.trim().toLowerCase();
  shown=all.filter(p=>cats.has(p.category)&&(!$('highway').value||p.highway===$('highway').value)&&(!$('route').value||p.route===$('route').value)&&($('bearingFilter').value==='all'||($('bearingFilter').value==='yes'?hasBearing(p):!hasBearing(p)))&&(!q||[p.name,p.id,p.highway,p.highwayName,p.event?.arah,p.event?.jenis].some(v=>String(v).toLowerCase().includes(q))));
  groups=locations(shown);markers.clearLayers();arrows.clearLayers();routes.clearLayers();$('poiCount').textContent=shown.length.toLocaleString('id-ID');$('locationCount').textContent=groups.length.toLocaleString('id-ID');
  groupMarkers=[];for(const g of groups){const m=L.marker([g.lat,g.lng],{icon:markerIcon(g),title:g.pois.map(p=>`${defs[p.category].label}: ${p.name}`).join(' / ')}).bindPopup(()=>popup(g),{maxWidth:340}).addTo(markers);groupMarkers.push({g,m});}
  $('mapStatus').textContent=`${groups.length} lokasi · ${shown.length} POI${$('showArrows').checked&&map.getZoom()<12?' · Perbesar peta untuk melihat panah':''}`;
  if(autoFit)fit();refreshArrows();
 }
 function options(id,pairs,first){const el=$(id),previous=el.value;el.replaceChildren(new Option(first,''));for(const [value,label] of pairs)el.add(new Option(label,value));if([...el.options].some(o=>o.value===previous))el.value=previous;}
 async function load(refresh=false){const request=++requestNumber;$('reload').disabled=true;$('mapStatus').textContent='Memuat data…';error('');try{
   const response=await fetch('api/pois?dataset='+encodeURIComponent($('dataset').value)+(refresh?'&refresh=1':''),{cache:'no-store'});const data=await response.json();if(request!==requestNumber)return;
   if(!response.ok)throw Error(data.warnings?.join(' ')||'HTTP '+response.status);
   serverPois=uniquePois(data.pois);all=[...serverPois,...mocks];$('warnings').replaceChildren();for(const text of data.warnings){const p=document.createElement('p');p.className='warning';p.textContent=text;$('warnings').append(p);}
   $('sourceStats').replaceChildren();for(const s of data.stats){const div=document.createElement('div');div.className='source-stat';div.textContent=s.error?`${s.file}: gagal dimuat`:`${s.file}${s.updatedAt?' ('+({api:'diperbarui',cache:'cache',stale:'data lama'}[s.mode]||'')+' '+new Date(s.updatedAt).toLocaleTimeString('id-ID')+')':''}: ${s.total} baris · ${s.valid} koordinat valid · ${s.invalid} dilewati${s.inactive?' · '+s.inactive+' non-aktif':''}${s.duplicateOf?' · salinan '+s.duplicateOf+' (tidak dihitung ulang)':''}`;$('sourceStats').append(div);}
   const invalid=data.stats.filter(s=>!s.duplicateOf).reduce((n,s)=>n+s.invalid,0);$('qualityTitle').textContent=`Informasi data · ${invalid} baris dilewati`;$('quality').open=data.warnings.some(w=>/gagal|sampel/.test(w));
   for(const type of Object.keys(defs))$('count-'+type).textContent=all.filter(p=>p.category===type).length;
   const highways=new Map();for(const p of all)if(p.highway&&(p.highwayName||!highways.has(p.highway)))highways.set(p.highway,p.highwayName||`Ruas ${p.highway}`);options('highway',[...highways].sort((a,b)=>a[1].localeCompare(b[1],'id',{numeric:true})),'Semua ruas');options('route',[...new Set(all.map(p=>p.route).filter(Boolean))].sort().map(v=>[v,v]),'Semua arah');
   render(true);window.dispatchEvent(new Event('pois-loaded'));
  }catch(e){if(request!==requestNumber)return;serverPois=[];all=[...mocks];render();error(e.message);$('mapStatus').textContent='Data gagal dimuat';}finally{if(request===requestNumber)$('reload').disabled=false;}}
 $('reload').onclick=()=>load(true);/* paksa ambil ulang dari API, lewati cache server */$('dataset').onchange=()=>{ for(const el of $('categories').querySelectorAll('input'))el.checked=isDefaultCat(el.value)||($('dataset').value==='legacy'&&el.value==='gerbang');$('search').value='';$('highway').value='';$('route').value='';$('bearingFilter').value='all';load();};$('fit').onclick=fit;
 $('categories').onchange=()=>render(true);for(const id of ['highway','route','bearingFilter'])$(id).onchange=()=>render(true);
 let timer;$('search').oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>render(true),180);};$('showArrows').onchange=()=>render(false);
 map.on('zoomend',()=>{refreshArrows();$('mapStatus').textContent=`${groups.length} lokasi · ${shown.length} POI${$('showArrows').checked&&map.getZoom()<12?' · Perbesar peta untuk melihat panah':''}`;});
 // POI mock dari mock-poi.js digabung ke data; deteksi simulasi ikut diperbarui lewat event pois-loaded.
 // Tambahan isi popup POI non-event dari modul lain: hook(p) mengembalikan elemen atau null.
 const popupHooks=[];const addPopupHook=fn=>popupHooks.push(fn);
 // Ganti field POI server (mis. setelah rest area diedit) tanpa menunggu muat ulang API.
 function updatePoi(key,patch){const i=serverPois.findIndex(p=>p.key===key);if(i<0)return null;serverPois[i]={...serverPois[i],...patch};all=[...serverPois,...mocks];map.closePopup();render(false);window.dispatchEvent(new Event('pois-loaded'));return serverPois[i];}
 function setMocks(list){mocks=list;all=[...serverPois,...mocks];for(const type of Object.keys(defs))$('count-'+type).textContent=all.filter(p=>p.category===type).length;render(false);window.dispatchEvent(new Event('pois-loaded'));}
 window.petaApp={map,pois:()=>all,setMocks,setDetected,addPopupHook,updatePoi,reload:()=>load(true)};
 load();
}
