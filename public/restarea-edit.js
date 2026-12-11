'use strict';
// ---------------------------------------------------------------------------
// Edit POI dari peta, langsung ke MySQL:
// - rest area: name, route (A/B), latitude, longitude, bearing pada tabel rest_areas (POST /api/restarea/:id)
// - gerbang:   asal, latitude_asal, longitude_asal, bearing pada tabel tbl_tarif_tol (POST /api/gerbang/:id)
// - Lat/long: klik "Pilih titik di peta" lalu klik peta, atau geser pin pratinjau.
// - Bearing: "Ikuti arah kursor" = bearing dari titik lat,long ke posisi kursor; klik peta untuk mengunci, Esc batal.
// Memakai helper global app.js: $, esc, defs, svg, arah, bearingBetween.
// ---------------------------------------------------------------------------
(()=>{
 const app=window.petaApp;if(!app?.addPopupHook)return;const {map}=app;
 const TOKEN_KEY='restarea-edit-token';
 // Per jenis POI: tabel, endpoint, dan pemetaan field form <-> kolom DB.
 const KINDS={
  restarea:{label:'rest area',table:'rest_areas',api:'api/restarea/',nameLabel:'Nama (name)',nameCol:'name',route:true,
   body:v=>({name:v.name,route:v.route,latitude:v.lat,longitude:v.lng,bearing:v.bearing}),
   row:r=>({name:r.name,route:r.route,lat:r.latitude,lng:r.longitude,bearing:r.bearing}),
   latCol:'latitude',lngCol:'longitude'},
  gerbang:{label:'gerbang',table:'tbl_tarif_tol',api:'api/gerbang/',nameLabel:'Asal (nama gerbang)',nameCol:'asal',route:false,
   body:v=>({asal:v.name,latitude_asal:v.lat,longitude_asal:v.lng,bearing:v.bearing}),
   row:r=>({name:r.asal,lat:r.latitude_asal,lng:r.longitude_asal,bearing:r.bearing}),
   latCol:'latitude_asal',lngCol:'longitude_asal'}
 };
 // Hanya POI dari API (id = primary key tabel); gerbang dari Untitled.json tidak punya id tbl_tarif_tol.
 const editable=p=>!p.mock&&/^\d+$/.test(String(p.id))&&(p.category==='restarea'||(p.category==='gerbang'&&p.source==='gerbang'));
 let config={enabled:false,tokenRequired:false},editing=null,mode=null,aimBefore=null;

 const setStatus=(text,state='')=>{$('raStatus').textContent=text;$('raStatus').dataset.state=state;};
 const num=v=>String(v).trim()===''?NaN:Number(v);
 const pointValue=()=>{const lat=num($('raLat').value),lng=num($('raLng').value);return Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180?{lat,lng}:null;};
 const bearingValue=()=>{if($('raBearing').value.trim()==='')return null;const v=Number($('raBearing').value);return Number.isFinite(v)?((Math.round(v)%360)+360)%360:null;};
 const setPoint=(lat,lng)=>{$('raLat').value=lat.toFixed(7);$('raLng').value=lng.toFixed(7);};
 const setBearing=b=>{$('raBearing').value=b===null?'':String(b);if(b!==null)$('raBearingRange').value=String(b);};

 // POI yang sedang diedit: modul lain (nav-sim) menyembunyikan garis bearing lamanya agar tidak menumpuk dengan pratinjau.
 const setEditingKey=key=>{app.editingKey=key;window.dispatchEvent(new Event('poi-edit-change'));};

 // ---------------- Pratinjau di peta ----------------
 const preview=L.layerGroup().addTo(map);let pin=null;
 const ahead=(p,deg,m)=>{const r=deg*Math.PI/180;return [p.lat+m*Math.cos(r)/111195,p.lng+m*Math.sin(r)/(111195*Math.cos(p.lat*Math.PI/180))];};
 const pinIcon=cat=>L.divIcon({className:'ra-pin',html:`<span style="background:${defs[cat].color}">${svg(cat)}</span>`,iconSize:[30,30],iconAnchor:[15,15]});
 let cursorLine=null;
 function draw(){
  preview.clearLayers();pin=null;cursorLine=null;if(!editing)return;
  const p=pointValue(),b=bearingValue(),o=editing.original,color=defs[editing.category].color;
  // Posisi lama (abu-abu) + garis ke posisi baru bila dipindah.
  L.circleMarker([o.lat,o.lng],{radius:6,color:'#687b90',weight:2,fillColor:'#fff',fillOpacity:1,dashArray:'2 3',interactive:false}).bindTooltip('Posisi lama').addTo(preview);
  if(!p)return;
  if(distanceM(o,p)>0.5)L.polyline([[o.lat,o.lng],[p.lat,p.lng]],{color:'#687b90',weight:2,dashArray:'4 4',interactive:false}).addTo(preview);
  if(b!==null){
   const tip=ahead(p,b,250),left=ahead({lat:tip[0],lng:tip[1]},b+150,60),right=ahead({lat:tip[0],lng:tip[1]},b-150,60);
   // Garis belakang = cermin garis depan (bearing + 180°), gaya putus-putus sama, tanpa kepala panah.
   const back=ahead(p,b+180,250);
   L.polyline([back,[p.lat,p.lng],tip],{color,weight:4,dashArray:'6 5',interactive:false}).addTo(preview);
   L.polyline([left,tip,right],{color,weight:4,interactive:false}).addTo(preview);
  }
  pin=L.marker([p.lat,p.lng],{icon:pinIcon(editing.category),draggable:true,zIndexOffset:4000,title:'Geser untuk memindahkan titik'}).addTo(preview);
  pin.on('drag',e=>{const ll=e.target.getLatLng();setPoint(ll.lat,ll.lng);});
  pin.on('dragend',()=>{draw();describe();});
 }
 function describe(){
  if(!editing)return;const o=editing.original,p=pointValue(),b=bearingValue(),parts=[];
  if(p&&distanceM(o,p)>0.5)parts.push(`titik dipindah ${Math.round(distanceM(o,p))} m`);
  if(b!==o.bearing)parts.push(`bearing ${o.bearing??'NULL'} → ${b??'NULL'}`);
  if(!mode)setStatus(parts.length?'Perubahan: '+parts.join(' · '):(b===null?'Bearing kosong (NULL).':`Arah ${arah(b)[0]} (${b}°)`),parts.length?'warn':'');
 }

 // ---------------- Mode klik peta / ikuti kursor ----------------
 function setMode(next){
  mode=next;cursorLine=null;
  $('raPick').classList.toggle('active',mode==='pick');$('raAim').classList.toggle('active',mode==='aim');
  map.getContainer().style.cursor=mode?'crosshair':'';
  if(mode==='pick')setStatus(`Klik peta untuk memindahkan titik ${editing?.kind.label||''}. Esc = batal.`);
  else if(mode==='aim'){aimBefore=bearingValue();setStatus('Gerakkan kursor: bearing mengikuti arah dari titik ke kursor. Klik peta untuk mengunci, Esc = batal.');}
  else describe();
 }
 $('raPick').onclick=()=>setMode(mode==='pick'?null:'pick');
 $('raAim').onclick=()=>{if(!pointValue())return setStatus('Isi latitude/longitude dulu.','warn');setMode(mode==='aim'?null:'aim');};
 function aimAt(latlng){
  const p=pointValue();if(!p||distanceM(p,latlng)<1)return false;
  setBearing(bearingBetween(p,latlng));draw();
  // Garis tipis titik → kursor agar arah yang dibidik terlihat.
  cursorLine=L.polyline([[p.lat,p.lng],latlng],{color:'#1a73e8',weight:1.5,dashArray:'3 4',interactive:false}).addTo(preview);
  $('raStatus').textContent=`Bearing ${bearingValue()}° (${arah(bearingValue())[0]}) · klik untuk mengunci, Esc = batal.`;
  return true;
 }
 map.on('mousemove',e=>{if(mode==='aim')aimAt(e.latlng);});
 map.on('click',e=>{
  if(mode==='pick'){setPoint(e.latlng.lat,e.latlng.lng);setMode(null);draw();describe();}
  else if(mode==='aim'){aimAt(e.latlng);setMode(null);draw();describe();} // layar sentuh: tanpa mousemove, klik langsung menentukan arah
 });
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||!mode)return;
  if(mode==='aim')setBearing(aimBefore);
  setMode(null);draw();describe();
 });

 // ---------------- Input form ----------------
 for(const id of ['raLat','raLng'])$(id).oninput=()=>{draw();describe();};
 $('raBearing').oninput=()=>{const b=bearingValue();if(b!==null)$('raBearingRange').value=String(b);draw();describe();};
 $('raBearingRange').oninput=()=>{$('raBearing').value=$('raBearingRange').value;draw();describe();};
 $('raBearingClear').onclick=()=>{setBearing(null);draw();describe();};

 function startEdit(p){
  const kind=KINDS[p.category];
  setEditingKey(p.key);
  editing={key:p.key,id:p.id,category:p.category,kind,original:{name:p.name,route:p.route,lat:p.lat,lng:p.lng,bearing:p.bearing}};
  $('raNameLabel').textContent=kind.nameLabel;$('raRouteRow').hidden=!kind.route;
  $('raName').value=p.name;$('raRoute').value=['A','B'].includes(p.route)?p.route:'A';
  setPoint(p.lat,p.lng);setBearing(p.bearing);if(p.bearing===null)$('raBearingRange').value='0';
  $('raEditTitle').innerHTML=`<b>${esc(p.name)}</b><br><small>${esc(kind.label)} · ID ${esc(p.id)} · tabel ${esc(kind.table)}</small>`;
  $('raEditForm').hidden=false;$('raEditBox').open=true;map.closePopup();setMode(null);draw();describe();
  $('raEditBox').scrollIntoView({block:'nearest',behavior:'smooth'});
  if(window.matchMedia('(max-width:760px)').matches)$('panelToggle').click();
 }
 function stopEdit(){if(editing)setEditingKey(null);editing=null;setMode(null);preview.clearLayers();$('raEditForm').hidden=true;setStatus('');}
 $('raCancel').onclick=stopEdit;

 // ---------------- Simpan ----------------
 async function post(body,token){
  const headers={'Content-Type':'application/json'};if(token)headers['X-Edit-Token']=token;
  const response=await fetch(editing.kind.api+encodeURIComponent(editing.id),{method:'POST',headers,body:JSON.stringify(body)});
  return {response,data:await response.json().catch(()=>({}))};
 }
 $('raSave').onclick=async()=>{
  if(!editing)return;
  const kind=editing.kind,name=$('raName').value.trim(),route=kind.route?$('raRoute').value:editing.original.route,p=pointValue(),bearing=bearingValue();
  if(!name)return setStatus(kind.nameLabel+' wajib diisi.','warn');
  if(!p)return setStatus('Latitude/longitude tidak valid.','warn');
  if($('raBearing').value.trim()!==''&&bearing===null)return setStatus('Bearing harus angka 0–359 atau kosong.','warn');
  const o=editing.original,lines=[];
  if(name!==o.name)lines.push(`${kind.nameCol}: ${o.name} → ${name}`);
  if(kind.route&&route!==o.route)lines.push(`route: ${o.route||'—'} → ${route}`);
  if(distanceM(o,p)>0.05)lines.push(`${kind.latCol},${kind.lngCol}: ${o.lat}, ${o.lng} → ${p.lat.toFixed(7)}, ${p.lng.toFixed(7)} (${Math.round(distanceM(o,p))} m)`);
  if(bearing!==o.bearing)lines.push(`bearing: ${o.bearing??'NULL'} → ${bearing??'NULL'}`);
  if(!lines.length)return setStatus('Tidak ada perubahan.');
  if(!confirm(`Simpan ke tabel ${kind.table} (id ${editing.id})?\n\n${lines.join('\n')}`))return;
  const body=kind.body({name,route,lat:p.lat,lng:p.lng,bearing});
  $('raSave').disabled=true;setStatus('Menyimpan…');
  try{
   let token='';try{token=localStorage.getItem(TOKEN_KEY)||'';}catch{}
   if(config.tokenRequired&&!token)token=prompt('Token edit:')||'';
   let {response,data}=await post(body,token);
   if(response.status===401){token=prompt('Token edit salah. Masukkan token edit:')||'';if(token)({response,data}=await post(body,token));}
   if(!response.ok)throw Error(data.error||'HTTP '+response.status);
   if(token)try{localStorage.setItem(TOKEN_KEY,token);}catch{}
   const r=kind.row(data.row||{}),lat=Number(r.lat??p.lat),lng=Number(r.lng??p.lng);
   const b=r.bearing===undefined?bearing:r.bearing===null||r.bearing===''?null:Math.round(Number(r.bearing))%360;
   const key=editing.key;stopEdit();
   const patch={name:String(r.name??name),lat,lng,bearing:b};if(kind.route)patch.route=String(r.route??route);
   app.updatePoi(key,patch);
   setStatus(`Tersimpan ke database (id ${r.id??''}).`,'ok');
  }catch(e){setStatus('Gagal menyimpan: '+e.message,'error');}
  finally{$('raSave').disabled=false;}
 };

 // ---------------- Tombol di popup rest area / gerbang ----------------
 app.addPopupHook(p=>{
  if(!config.enabled||!editable(p))return null;
  const b=document.createElement('button');b.type='button';b.className='ra-edit-btn';b.textContent='✎ Edit '+KINDS[p.category].label;
  b.onclick=()=>startEdit(p);return b;
 });

 fetch('api/restarea-edit',{cache:'no-store'}).then(r=>r.json()).then(c=>{
  config={enabled:Boolean(c.enabled),tokenRequired:Boolean(c.tokenRequired)};
  $('raEditNote').textContent=config.enabled
   ?'Klik ikon rest area atau gerbang di peta, lalu "✎ Edit …". Rest area → tabel rest_areas (name, route, latitude, longitude, bearing); gerbang → tabel tbl_tarif_tol (asal, latitude_asal, longitude_asal, bearing). Disimpan langsung ke database.'
   :'Edit rest area / gerbang belum aktif: isi DB_HOST, DB_USER, DB_PASSWORD, DB_NAME di .env server lalu restart.';
 }).catch(()=>{$('raEditNote').textContent='Gagal memeriksa konfigurasi edit.';});
})();
