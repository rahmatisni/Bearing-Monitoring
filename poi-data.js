import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { bearingFor } from './bearing-ruas.js';
import { buildSpeechMessage } from './speech.js';
import { loadApiSource, extractRows } from './travoy-api.js';
export const categories = [
 {id:'gerbang',label:'Gerbang',color:'#174eb6',file:'gerbang.json'},
 {id:'restarea',label:'Rest area',color:'#138064',file:'restarea.json'},
 {id:'blackspot',label:'Blackspot',color:'#d74536',file:'blackspot.json'}
];
const number=v=>v===null||v===undefined||typeof v==='boolean'||String(v).trim()===''?NaN:Number(v);
export function bearing(v){const n=number(v);return Number.isFinite(n)?Math.round(((n%360)+360)%360)%360:null;}
function point(lat,lng){const a=number(lat),b=number(lng);return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180&&(a!==0||b!==0)?{lat:a,lng:b}:null;}
const scalar=v=>['string','number'].includes(typeof v)?String(v):'';
function simulations(rows){if(!Array.isArray(rows))return [];return rows.flatMap(a=>{
 const p=point(a?.position_500m?.latitude,a?.position_500m?.longitude),b=bearing(a?.bearing);
 if(!p||b===null)return [];
 const geometry=(Array.isArray(a.geometry_last_500m)?a.geometry_last_500m:[]).flatMap(c=>{if(!Array.isArray(c))return [];const p=point(c[1],c[0]);return p?[[p.lat,p.lng]]:[];});
 return [{...p,bearing:b,road:scalar(a.road_name),snapMeters:Number.isFinite(number(a.destination_snap_m))?number(a.destination_snap_m):null,geometry}];
});}
export function normalize(rows,category,source,{force=false}={}){
 if(!Array.isArray(rows))throw new Error('Format JSON harus berupa array');
 let invalid=0;const pois=[];
 for(const [index,r] of rows.entries()){
  const p=point(r?.latitude??r?.latitude_asal??r?.lat,r?.longitude??r?.longitude_asal??r?.lon);
  if(!p){invalid++;continue;}
  const detected=force?category:(r.nama_gerbang!==undefined||r.id_gerbang!==undefined)?'gerbang':(r.km!==undefined&&(r.jalur!==undefined||r.id_induk!==undefined))?'blackspot':(r.id_realtime!==undefined&&r.name!==undefined)?'restarea':category;
  // Explicit allowlist: internal tokens and arbitrary source fields are not sent to the browser.
  pois.push({key:`${source}:${detected}:${index}`,id:scalar(r.id??r.id_gerbang??index),category:detected,source,name:scalar(r.name??r.nama_gerbang??r.nama??r.km??`${detected} ${index+1}`),...p,route:scalar(r.route??r.jalur??r.arah_tujuan),highway:scalar(r.highway_id??r.id_ruas),highwayName:scalar(r.nama_ruas),active:r.aktif===undefined?null:scalar(r.aktif),bearing:bearing(r.bearing),simulations:simulations(r.bearing_simulations),simulationStatus:scalar(r.bearing_status)});
 }
 return {pois,total:rows.length,valid:pois.length,invalid};
}
// ---------------------------------------------------------------------------
// Event lalin (response info lalin: data_kejadian, atau event_lalin.json: data)
// ---------------------------------------------------------------------------
export const eventTypes=[
 {id:'gangguan_lalin',label:'Gangguan lalin',color:'#e8590c'},
 {id:'rekayasa_lalin',label:'Rekayasa lalin',color:'#7b3fe4'},
 {id:'pemeliharaan',label:'Pemeliharaan',color:'#b86e00'}
];
const text=v=>typeof v==='string'?v.trim():typeof v==='number'?String(v):'';
const BULAN=['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'];
// Sama seperti backend (moment.utc): jam di database sudah WIB, jadi bagian UTC dibaca apa adanya.
function waktuText(r,type){
 if(text(r.date_formatted_hu))return text(r.date_formatted_hu);
 const raw=text(type==='gangguan_lalin'?r.waktu_kejadian:r.waktu_awal);
 const m=raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
 return m?`${Number(m[3])} ${BULAN[Number(m[2])-1]} ${m[1]}, ${m[4]}:${m[5]} WIB`:raw;
}
export function normalizeEvents(json,source='event'){
 if(json?.status===false||json?.status===0)throw new Error(`API mengembalikan status gagal${json.message?': '+json.message:''}`);
 const root=json?.data_kejadian??json?.data??json;
 // infoLalinreg mengirim data_kejadian: [] saat error di backend.
 if(!root||typeof root!=='object'||Array.isArray(root))throw new Error('Format event lalin harus objek berisi gangguan_lalin, rekayasa_lalin, pemeliharaan');
 let total=0,invalid=0,inactive=0;const pois=[];
 for(const {id:type,label} of eventTypes){
  const rows=root[type]??[];
  if(!Array.isArray(rows))throw new Error(`${type} harus berupa array`);
  rows.forEach((r,index)=>{
   total++;
   // Hanya kejadian aktif (id_status 2), sama seperti collectActiveEvents.
   if(r?.id_status!==undefined&&r?.id_status!==null&&String(r.id_status)!=='2'){inactive++;return;}
   const p=point(r?.lat,r?.lon);
   if(!p){invalid++;return;}
   const jenis=text(r.ket_tipe_gangguan)||text(r.ket_jenis_kegiatan)||label,km=text(r.km),ruas=text(r.nama_ruas);
   // Response API sudah membawa `bearing`; event_lalin.json mentah belum, jadi diambil dari tabel ruas × jalur.
   const fromJson=r.bearing!==undefined,b=fromJson?bearing(r.bearing):bearingFor(ruas,r.jalur);
   pois.push({key:`${source}:${type}:${index}`,id:scalar(r.idx??index),category:type,source,name:km?`${jenis} · KM ${km}`:jenis,...p,
    route:text(r.jalur).toUpperCase(),highway:ruas,highwayName:ruas,active:null,bearing:b,bearingSource:fromJson?'json':'tabel',simulations:[],simulationStatus:'',
    event:{jenis,km,arah:text(r.arah),lajur:text(r.lajur),status:text(r.ket_status),dampak:text(r.dampak),range:text(r.range_km_pekerjaan),
     detail:text(r.detail_kejadian??r.keterangan_detail),waktu:waktuText(r,type),
     // Teks TTS dari API (`speech`, berisi {distance}); jika tidak ada, dibuat dengan logika controller.
     speech:text(r.speech)||buildSpeechMessage(r,type),speechSource:text(r.speech)?'api':'dibuat'}});
  });
 }
 return {pois,total,valid:pois.length,invalid,inactive};
}
// ---------------------------------------------------------------------------
// Sumber data: gerbang dari file, rest area / blackspot / event lalin dari API
// ---------------------------------------------------------------------------
const jam=iso=>iso?new Date(iso).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' WIB':'';
export async function loadPois(directory,{legacy=false,legacyPath,events=false,eventsOnly=false,refresh=false,fetchImpl,env}={}){
 const warnings=[],stats=[],pois=[];
 if(legacy){
  try{const r=normalize(JSON.parse(await readFile(legacyPath??path.join(directory,'Untitled.json'),'utf8')),'gerbang','Untitled.json');pois.push(...r.pois);const {pois:_,...s}=r;stats.push({category:'gerbang',file:'Untitled.json',...s});}
  catch{warnings.push('Untitled.json gagal dibaca. Periksa keberadaan file dan format array JSON.');stats.push({category:'gerbang',file:'Untitled.json',total:0,valid:0,invalid:0,error:true});}
  return {dataset:'legacy',categories,eventTypes,stats,warnings,pois,validSources:stats.filter(s=>!s.error).length};
 }
 const jobs=[];
 if(!eventsOnly){
  // Belum ada API gerbang: tetap dari data/gerbang.json, hanya baris berstruktur gerbang.
  jobs.push(['gerbang',async()=>{
   const r=normalize(JSON.parse(await readFile(path.join(directory,'gerbang.json'),'utf8')),'gerbang','gerbang.json');
   const items=r.pois.filter(p=>p.category==='gerbang');
   return {pois:items,total:r.total,valid:items.length,invalid:r.invalid,file:'gerbang.json'};
  },'gerbang.json']);
  for(const c of ['restarea','blackspot'])jobs.push([c,()=>loadApiSource(c,json=>normalize(extractRows(json),c,c,{force:true}),{refresh,fetchImpl,env}),c]);
 }
 if(events||eventsOnly)jobs.push(['event',()=>loadApiSource('event',json=>normalizeEvents(json),{refresh,fetchImpl,env}),'event']);
 const results=await Promise.allSettled(jobs.map(([,run])=>run()));
 results.forEach((r,i)=>{
  const [category,,fallbackFile]=jobs[i];
  if(r.status==='rejected'){
   warnings.push(`${r.reason?.label??fallbackFile} gagal dimuat: ${r.reason?.message??'error'}. Kategori lain tetap ditampilkan.`);
   stats.push({category,file:r.reason?.label??fallbackFile,total:0,valid:0,invalid:0,error:true});return;
  }
  const {pois:items,...s}=r.value;pois.push(...items);stats.push({category,...s});
  if(s.mode==='stale')warnings.push(`${s.file} gagal diperbarui (${s.error}); memakai data terakhir pukul ${jam(s.updatedAt)}.`);
  if(s.mode==='sampel')warnings.push(`Mode sampel (TRAVOY_OFFLINE=1): ${s.file} dibaca dari file, bukan API.`);
  if(s.inactive)warnings.push(`${s.inactive} event dengan status selain aktif (id_status 2) tidak ditampilkan.`);
 });
 return {dataset:eventsOnly?'event':'latest',categories,eventTypes,stats,warnings,pois,validSources:stats.filter(s=>!s.error).length,updatedAt:new Date().toISOString()};
}
