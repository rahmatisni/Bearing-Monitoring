import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalize,normalizeEvents,bearing,loadPois} from './poi-data.js';
import {clearApiCache,extractRows} from './travoy-api.js';
import {createServer} from './server.js';
import {parseEnv,loadEnvFile} from './env.js';

const here=fileURLToPath(new URL('.',import.meta.url));
const dataDirectory=path.join(here,'data');
const sample=name=>readFile(path.join(here,'samples',name),'utf8');
const TOKEN='TEST-TOKEN-RAHASIA';
const env={TRAVOY_TOKEN:TOKEN,TRAVOY_ID_USER:'199794',TRAVOY_API_BASE:'https://api.test:3000',CACHE_TTL_SECONDS:'60'};

// API tiruan: menjawab dari samples/, mencatat request, bisa dibuat gagal.
function mockApi({fail=new Set()}={}){
 const calls=[];
 const files={'/gerbangnear':'gerbangnear.json','/info_lalin_region':'info_lalin_region.json','/restarea':'restarea.json','/blackspot':'blackspot.json'};
 const fetchImpl=async(url,init)=>{
  const u=new URL(url);calls.push({path:u.pathname,init,body:Object.fromEntries(new URLSearchParams(init.body))});
  if(fail.has(u.pathname))return new Response('down',{status:502});
  return new Response(await sample(files[u.pathname]),{status:200,headers:{'Content-Type':'application/json'}});
 };
 return {fetchImpl,calls,fail};
}

test('new schema: validate coordinates, retain zero bearing, round headings, omit private fields',()=>{
 const result=normalize([{id:1,name:'KM 19 A',latitude:'-6.2',longitude:'107',bearing:'359.9',token:'PRIVATE'}, {id:2,latitude:0,longitude:100,bearing:0}, {id:3,latitude:'',longitude:'107'}, {id:4,latitude:0,longitude:0}, {id:5,latitude:91,longitude:107}, {id:6,latitude:-6,longitude:107,bearing:null}], 'restarea','restarea.json');
 assert.equal(result.valid,3);assert.equal(result.invalid,3);
 assert.equal(result.pois[0].bearing,0);assert.equal(result.pois[1].bearing,0);assert.equal(result.pois[2].bearing,null);
 assert(!JSON.stringify(result).includes('PRIVATE'));assert(!('token' in result.pois[0]));
 assert.equal(bearing(-90),270);assert.equal(bearing(''),null);assert.equal(bearing('abc'),null);
});

test('legacy schema and approach positions remain supported',()=>{
 const data=normalize([{id_gerbang:4,nama_gerbang:'Gerbang A',latitude_asal:'-6',longitude_asal:'107',id_ruas:2,bearing:null,bearing_status:'multiple_approaches',bearing_simulations:[{bearing:100.6,position_500m:{latitude:-6.001,longitude:107.002},geometry_last_500m:[[107.002,-6.001],[107,-6]],destination_snap_m:2}]}],'gerbang','Untitled.json');
 assert.equal(data.pois[0].simulations[0].bearing,101);assert.deepEqual(data.pois[0].simulations[0].geometry[0],[-6.001,107.002]);assert.equal(data.pois[0].name,'Gerbang A');
});

test('extractRows: array langsung, data/results, data bersarang, dan status gagal',()=>{
 assert.equal(extractRows([1,2]).length,2);
 assert.equal(extractRows({status:true,data:[1]}).length,1);
 assert.equal(extractRows({results:[1,2,3]}).length,3);
 assert.equal(extractRows({data:{restarea:[1]}}).length,1);
 assert.throws(()=>extractRows({status:false,message:'token expired'}),/token expired/);
 assert.throws(()=>extractRows({status:true}),/array/);
});

test('API: request POST + Bearer dari env, kategori lengkap, token tidak bocor ke output',async t=>{
 clearApiCache();t.after(clearApiCache);
 const api=mockApi();
 const result=await loadPois(dataDirectory,{events:true,fetchImpl:api.fetchImpl,env});
 const count=c=>result.pois.filter(p=>p.category===c).length;
 assert.deepEqual({gerbang:count('gerbang'),restarea:count('restarea'),blackspot:count('blackspot'),event:result.pois.filter(p=>p.event).length},{gerbang:141,restarea:158,blackspot:64,event:83});
 assert.equal(api.calls.length,4);
 for(const c of api.calls){assert.equal(c.init.method,'POST');assert.equal(c.init.headers.Authorization,'Bearer '+TOKEN);assert.equal(c.init.headers['Content-Type'],'application/x-www-form-urlencoded');}
 assert.deepEqual(api.calls.find(c=>c.path==='/info_lalin_region').body,{id_user:'199794'});
 assert.deepEqual(api.calls.find(c=>c.path==='/restarea').body,{token:TOKEN});
 assert.deepEqual(api.calls.find(c=>c.path==='/blackspot').body,{token:TOKEN});
 assert.deepEqual(api.calls.find(c=>c.path==='/gerbangnear').body,{lat:'-6.296480401344873',lon:'106.95660917887113'});
 assert.equal(result.pois.find(p=>p.category==='gerbang'&&p.id==='158').name,'Setu');
 assert(!JSON.stringify(result).includes(TOKEN));
 assert(result.stats.every(s=>s.mode==='api'));
 assert.equal(result.pois.find(p=>p.highwayName==='Balikpapan-Samarinda'&&p.route==='B').bearing,191); // bearing dari response
});

test('API: cache, refresh, gagal dengan cache lama (stale), dan gagal tanpa cache',async t=>{
 clearApiCache();t.after(clearApiCache);
 const api=mockApi();
 await loadPois(dataDirectory,{events:true,fetchImpl:api.fetchImpl,env});
 await loadPois(dataDirectory,{events:true,fetchImpl:api.fetchImpl,env});
 assert.equal(api.calls.length,4,'request kedua dalam TTL memakai cache');
 await loadPois(dataDirectory,{events:true,refresh:true,fetchImpl:api.fetchImpl,env});
 assert.equal(api.calls.length,8,'refresh=1 melewati cache');
 api.fail.add('/blackspot');
 const stale=await loadPois(dataDirectory,{events:true,refresh:true,fetchImpl:api.fetchImpl,env});
 assert.equal(stale.pois.filter(p=>p.category==='blackspot').length,64);
 assert.equal(stale.stats.find(s=>s.category==='blackspot').mode,'stale');
 assert(stale.warnings.some(w=>w.includes('/blackspot gagal diperbarui')));
 clearApiCache();
 const down=await loadPois(dataDirectory,{events:true,fetchImpl:api.fetchImpl,env});
 assert.equal(down.pois.filter(p=>p.category==='blackspot').length,0);
 assert.equal(down.pois.filter(p=>p.category==='restarea').length,158,'kategori lain tetap tampil');
 assert(down.warnings.some(w=>w.includes('API /blackspot gagal dimuat: HTTP 502')));
});

test('API: token kosong dan mode sampel (TRAVOY_OFFLINE=1)',async t=>{
 clearApiCache();t.after(clearApiCache);
 const api=mockApi();
 const noToken=await loadPois(dataDirectory,{eventsOnly:true,fetchImpl:api.fetchImpl,env:{}});
 assert.equal(api.calls.length,0);assert.equal(noToken.validSources,0);assert(noToken.warnings.some(w=>w.includes('TRAVOY_TOKEN belum diisi')));
 const offline=await loadPois(dataDirectory,{events:true,env:{TRAVOY_OFFLINE:'1'}});
 assert.equal(offline.pois.filter(p=>p.event).length,83);assert(offline.warnings.some(w=>w.includes('Mode sampel')));
});

test('event lalin: kategori, jalur, bearing, status aktif dan field yang dikirim',()=>{
 const json={data_kejadian:{gangguan_lalin:[{idx:1,nama_ruas:'Surabaya-Gempol',km:'005+400',jalur:'b',lajur:'Bahu',lat:-7.26,lon:112.7,ket_tipe_gangguan:'Kendaraan Gangguan',waktu_kejadian:'2026-12-07T12:36:00.000Z',id_status:2,arah:'Surabaya',bearing:352,detail_kejadian:'Ban bocor',created_by:'PRIVATE'},{idx:2,lat:-7,lon:112,id_status:1,bearing:10}],
  pemeliharaan:[{idx:'3',nama_ruas:'Probolinggo - Banyuwangi',km:'863+000',jalur:'A',lat:-7.76,lon:113.45,ket_jenis_kegiatan:'Pekerjaan Marka',keterangan_detail:'Marka',waktu_awal:'2026-12-07T10:30:00.000Z',id_status:2,bearing:null},{idx:'4',lat:'',lon:113,id_status:2}],rekayasa_lalin:[]}};
 const r=normalizeEvents(json);
 assert.deepEqual([r.total,r.valid,r.invalid,r.inactive],[4,2,1,1]);
 const [g,m]=r.pois;
 assert.equal(g.category,'gangguan_lalin');assert.equal(g.route,'B');assert.equal(g.bearing,352);assert.equal(g.name,'Kendaraan Gangguan · KM 005+400');
 assert.equal(g.event.waktu,'7 Des 2026, 12:36 WIB');assert.equal(g.event.detail,'Ban bocor');
 assert.equal(m.category,'pemeliharaan');assert.equal(m.bearing,null);assert.equal(m.event.detail,'Marka');
 assert(!JSON.stringify(r).includes('PRIVATE'));
 assert.equal(normalizeEvents({data:{gangguan_lalin:[{lat:-6,lon:107,id_status:'2',bearing:0}]}}).pois[0].bearing,0);
 assert.throws(()=>normalizeEvents([]));
 assert.throws(()=>normalizeEvents({message:'success',status:1,data_kejadian:[]}),/Format event/);
});

test('event_lalin.json mentah tanpa bearing: bearing diambil dari tabel ruas × jalur',async()=>{
 const r=normalizeEvents(JSON.parse(await sample('event_lalin-raw.json')));
 assert.equal(r.valid,24);assert(r.pois.every(p=>p.bearingSource==='tabel'));
 const by=k=>r.pois.find(p=>p.id===k);
 assert.equal(by('135453').bearing,292); // Kualanamu-Tebing Tinggi B
 assert.equal(by('135548').bearing,243); // 'Semarang - Batang' B
 assert.equal(by('36975').bearing,117);  // 'JORR 2 Serpong-Cinere' A
 assert.equal(by('135946').bearing,355); // Gempol-Pandaan B
 assert.equal(r.pois.filter(p=>p.bearing===null).length,0);
});

test('API /gerbangnear gagal tidak menghalangi kategori lain',async t=>{
 clearApiCache();t.after(clearApiCache);
 const result=await loadPois(dataDirectory,{fetchImpl:mockApi({fail:new Set(['/gerbangnear'])}).fetchImpl,env});
 assert.equal(result.stats.find(s=>s.category==='gerbang').error,true);
 assert.equal(result.pois.filter(p=>p.category==='restarea').length,158);
});

test('server: /api/pois, dataset=event, refresh, aset, legacy, dan 503',async t=>{
 clearApiCache();t.after(clearApiCache);
 const api=mockApi();
 const server=createServer({fetchImpl:api.fetchImpl,env});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base=`http://127.0.0.1:${server.address().port}`;
 const result=await (await fetch(base+'/api/pois')).json();
 assert.equal(result.pois.filter(p=>!p.event).length,363);assert.equal(result.pois.filter(p=>p.event).length,83);
 assert(!JSON.stringify(result).includes(TOKEN));
 const events=await (await fetch(base+'/api/pois?dataset=event')).json();assert.equal(events.dataset,'event');assert.equal(events.pois.length,83);
 const before=api.calls.length;await fetch(base+'/api/pois?dataset=event&refresh=1');assert.equal(api.calls.length,before+1);
 const legacy=await (await fetch(base+'/api/pois?dataset=legacy')).json();assert.equal(legacy.pois.length,1677);assert(legacy.pois.some(p=>p.simulations.length));
 const css=await fetch(base+'/app.css');assert.equal(css.status,200);assert.match(css.headers.get('content-type'),/text\/css/);
 for(const f of ['/poi-data.js','/.env','/travoy-api.js','/samples/restarea.json'])assert.equal((await fetch(base+f)).status,404);
 clearApiCache();
 const bad=createServer({dataDirectory:'/nonexistent/multi-poi-test',fetchImpl:api.fetchImpl,env:{}});await new Promise(resolve=>bad.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>bad.close(resolve)));
 assert.equal((await fetch(`http://127.0.0.1:${bad.address().port}/api/pois`)).status,503);
});

test('.env: parse KEY=VALUE, kutip, komentar, tidak menimpa env yang sudah ada',async t=>{
 const parsed=parseEnv('\uFEFF# komentar\nA=1\nexport B = "dua kata"\nC=\'x#y\'\nD=nilai # komentar\n\nE=\nBUKAN BARIS\r\nTOKEN=eyJ.abc.def-_\n');
 assert.deepEqual(parsed,{A:'1',B:'dua kata',C:'x#y',D:'nilai',E:'',TOKEN:'eyJ.abc.def-_'});
 const dir=await mkdtemp(path.join(tmpdir(),'env-'));t.after(()=>rm(dir,{recursive:true}));
 await writeFile(path.join(dir,'.env'),'PORT=3005\nTRAVOY_ID_USER=199794\n');
 const env={PORT:'4000'};
 assert.equal(loadEnvFile(path.join(dir,'.env'),env),true);
 assert.deepEqual(env,{PORT:'4000',TRAVOY_ID_USER:'199794'});
 assert.equal(loadEnvFile(path.join(dir,'tidak-ada.env'),{}),false);
});

test('speech: dari API jika ada, selain itu buildSpeechMessage (sama dengan output API)',async()=>{
 const api=JSON.parse(await sample('info_lalin_region.json'));
 const fromApi=normalizeEvents(api);assert(fromApi.pois.every(p=>p.event.speechSource==='api'&&p.event.speech.includes('{distance}')));
 // buang field speech: hasil buildSpeechMessage harus identik dengan speech dari API
 const stripped=JSON.parse(JSON.stringify(api));for(const items of Object.values(stripped.data_kejadian))for(const i of items)delete i.speech;
 const rebuilt=normalizeEvents(stripped);
 assert.deepEqual(rebuilt.pois.map(p=>p.event.speech),fromApi.pois.map(p=>p.event.speech));
 assert(rebuilt.pois.every(p=>p.event.speechSource==='dibuat'));
 const raw=normalizeEvents(JSON.parse(await sample('event_lalin-raw.json')));
 assert.equal(raw.pois.find(p=>p.id==='135948').event.speech,'Dalam {distance} menuju Bandung terdapat Kendaraan Gangguan. Gunakan lajur kanan.');
});

test('app.js: handler UI tidak tertutup komentar // di baris yang sama',async()=>{
 const lines=(await readFile(path.join(here,'public','app.js'),'utf8')).split('\n');
 for(const handler of ["$('dataset').onchange","$('fit').onclick","$('reload').onclick","$('categories').onchange","map.on('popupclose'"]){
  const line=lines.find(l=>l.includes(handler));assert(line,`${handler} tidak ditemukan`);
  const before=line.slice(0,line.indexOf(handler)).replace(/https?:\/\//g,'');
  assert(!before.includes('//'),`${handler} berada setelah komentar //`);
 }
});
