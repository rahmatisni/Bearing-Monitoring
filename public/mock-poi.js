'use strict';
// ---------------------------------------------------------------------------
// Mock POI pemeliharaan: input lat,lng + bearing (+ jalur, nama, teks suara) untuk menguji deteksi simulasi.
// Disimpan di localStorage (browser ini saja) dan digabung ke data lewat petaApp.setMocks(),
// sehingga tampil di peta seperti event pemeliharaan biasa dan ikut dideteksi nav-sim.js.
// Memakai helper global dari app.js: $, esc, badge, defs, arah.
// ---------------------------------------------------------------------------
(()=>{
 const app=window.petaApp;if(!app?.setMocks)return;const {map}=app;
 const KEY='peta-mock-pois',CATEGORY='pemeliharaan';
 const DEFAULT_SPEECH='Hati-hati, {distance} lagi ada pekerjaan pemeliharaan jalan.';
 let list=[];
 try{list=JSON.parse(localStorage.getItem(KEY)||'[]').filter(m=>Number.isFinite(m?.lat)&&Number.isFinite(m?.lng)&&Number.isFinite(m?.bearing));}catch{list=[];}

 // Bentuk POI sama dengan event pemeliharaan dari server (poi-data.js), ditambah penanda mock.
 const toPoi=m=>({key:'mock:'+m.id,id:'MOCK-'+m.id,category:CATEGORY,source:'mock',mock:true,name:`${m.name} (mock)`,lat:m.lat,lng:m.lng,
  route:m.route,highway:'',highwayName:'Mock',active:null,bearing:m.bearing,bearingSource:'mock',simulations:[],simulationStatus:'',
  event:{jenis:`${m.name} (mock)`,km:'',arah:'',lajur:'',status:'Mock',dampak:'',range:'',detail:'POI mock, dibuat manual untuk pengujian.',waktu:'',speech:m.speech,speechSource:'mock'}});
 const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(list));}catch{}app.setMocks(list.map(toPoi));renderList();};

 // ---------------- Input ----------------
 const setStatus=(text,state='')=>{$('mockStatus').textContent=text;$('mockStatus').dataset.state=state;};
 function parseLatLng(text){
  const m=String(text).trim().match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);if(!m)return null;
  const lat=Number(m[1]),lng=Number(m[2]);return Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:null;
 }
 const bearingValue=()=>{const v=Number($('mockBearing').value);return $('mockBearing').value!==''&&Number.isFinite(v)?((Math.round(v)%360)+360)%360:null;};

 // Pratinjau: titik + panah arah bearing di peta sebelum ditambahkan.
 const preview=L.layerGroup().addTo(map);
 const ahead=(p,deg,m)=>{const r=deg*Math.PI/180;return [p.lat+m*Math.cos(r)/111195,p.lng+m*Math.sin(r)/(111195*Math.cos(p.lat*Math.PI/180))];};
 function drawPreview(){
  preview.clearLayers();const p=parseLatLng($('mockLatLng').value),b=bearingValue();
  $('mockBearingText').textContent=b===null?'Bearing 0–359°.':`Arah ${arah(b)[0]} (${b}°)`;
  if(!p||!$('mockBox').open)return;
  const color=defs[CATEGORY].color;
  L.circleMarker([p.lat,p.lng],{radius:7,color,weight:3,fillColor:'#fff',fillOpacity:1,dashArray:'3 3',interactive:false}).addTo(preview);
  if(b!==null){
   const tip=ahead(p,b,250),left=ahead({lat:tip[0],lng:tip[1]},b+150,60),right=ahead({lat:tip[0],lng:tip[1]},b-150,60);
   L.polyline([[p.lat,p.lng],tip],{color,weight:3,dashArray:'6 5',interactive:false}).addTo(preview);
   L.polyline([left,tip,right],{color,weight:3,interactive:false}).addTo(preview);
  }
 }
 $('mockBearing').oninput=()=>{const b=bearingValue();if(b!==null)$('mockBearingRange').value=String(b);drawPreview();};
 $('mockBearingRange').oninput=()=>{$('mockBearing').value=$('mockBearingRange').value;drawPreview();};
 $('mockLatLng').oninput=drawPreview;$('mockBox').addEventListener('toggle',drawPreview);

 let picking=false;
 $('mockPick').onclick=()=>{picking=true;map.getContainer().style.cursor='crosshair';setStatus('Klik peta untuk memilih titik mock…');};
 map.on('click',e=>{if(!picking)return;picking=false;map.getContainer().style.cursor='';$('mockLatLng').value=`${e.latlng.lat.toFixed(6)},${e.latlng.lng.toFixed(6)}`;setStatus('Titik dipilih. Atur bearing lalu klik "Tambah mock".');drawPreview();});

 $('mockAdd').onclick=()=>{
  const p=parseLatLng($('mockLatLng').value),b=bearingValue();
  if(!p)return setStatus('Lat, lng tidak valid. Contoh: -6.252433,106.987820','warn');
  if(b===null)return setStatus('Bearing harus angka 0–359.','warn');
  const id=Date.now().toString(36);
  list.push({id,name:$('mockName').value.trim()||'Pemeliharaan',lat:p.lat,lng:p.lng,bearing:b,route:$('mockRoute').value,speech:$('mockSpeech').value.trim()||DEFAULT_SPEECH});
  save();setStatus(`Mock ditambahkan (${list.length} total). Hitung ulang rute tidak perlu; deteksi diperbarui otomatis.`,'ok');
 };
 $('mockClear').onclick=()=>{if(!list.length||!confirm(`Hapus ${list.length} POI mock?`))return;list=[];save();setStatus('Semua mock dihapus.');};

 // ---------------- Daftar ----------------
 function renderList(){
  const box=$('mockList');box.replaceChildren();
  if(!list.length){const e=document.createElement('div');e.className='empty';e.textContent='Belum ada POI mock.';box.append(e);return;}
  for(const m of list){
   const row=document.createElement('div');row.className='item mock-item';
   row.innerHTML=`${badge(CATEGORY)}<span class="text"><b>${esc(m.name)}</b><small>${m.lat.toFixed(6)}, ${m.lng.toFixed(6)} · ${arah(m.bearing)[1]} ${m.bearing}°${m.route?' · jalur '+esc(m.route):''}</small></span>`;
   const go=document.createElement('button');go.type='button';go.textContent='◎';go.title='Tampilkan di peta';go.setAttribute('aria-label','Tampilkan di peta');
   go.onclick=()=>map.setView([m.lat,m.lng],Math.max(map.getZoom(),16));
   const edit=document.createElement('button');edit.type='button';edit.textContent='✎';edit.title='Salin ke form (lalu hapus yang lama bila perlu)';edit.setAttribute('aria-label','Salin ke form');
   edit.onclick=()=>{$('mockLatLng').value=`${m.lat},${m.lng}`;$('mockBearing').value=String(m.bearing);$('mockBearingRange').value=String(m.bearing);$('mockRoute').value=m.route||'';$('mockName').value=m.name;$('mockSpeech').value=m.speech===DEFAULT_SPEECH?'':m.speech;drawPreview();};
   const del=document.createElement('button');del.type='button';del.textContent='✕';del.title='Hapus mock ini';del.setAttribute('aria-label','Hapus mock ini');
   del.onclick=()=>{list=list.filter(x=>x!==m);save();setStatus('Mock dihapus.');};
   const actions=document.createElement('span');actions.className='mock-actions';actions.append(go,edit,del);row.append(actions);box.append(row);
  }
 }

 drawPreview();
 if(list.length)app.setMocks(list.map(toPoi));
 renderList();
})();
