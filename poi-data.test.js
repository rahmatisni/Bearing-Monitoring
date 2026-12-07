import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {normalize,normalizeEvents,bearing,loadPois} from './poi-data.js';
import {createServer} from './server.js';
const dataDirectory=fileURLToPath(new URL('./data',import.meta.url));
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
test('identical mixed-schema uploads are read once and categorized by schema',async()=>{
 const result=await loadPois(dataDirectory);assert.equal(result.stats.length,3);
 assert(result.warnings.some(w=>w.includes('identik')));
 for(const s of result.stats){assert.equal(s.total,597);assert.equal(s.valid,593);assert.equal(s.invalid,4);}
 assert.equal(result.pois.length,593);assert.equal(new Set(result.pois.map(p=>p.category)).size,3);
 assert.deepEqual(Object.fromEntries(['gerbang','restarea','blackspot'].map(c=>[c,result.pois.filter(p=>p.category===c).length])),{gerbang:371,restarea:158,blackspot:64});
 assert.equal(result.stats.filter(s=>s.duplicateOf).length,2);
 assert.equal(result.pois.find(p=>p.category==='blackspot').name,'KM 33+000 - 34+000');
 assert(!JSON.stringify(result).includes('"token"'));
});
test('a broken source does not prevent other POI categories loading',async t=>{
 const dir=await mkdtemp(path.join(tmpdir(),'multi-poi-'));t.after(()=>rm(dir,{recursive:true}));
 await writeFile(path.join(dir,'gerbang.json'),'broken');await writeFile(path.join(dir,'restarea.json'),'[{"id":1,"latitude":-6,"longitude":107}]');
 const result=await loadPois(dir);assert.equal(result.validSources,1);assert.equal(result.pois.length,1);assert.equal(result.stats.filter(s=>s.error).length,2);
});
test('new API and assets work; legacy API remains available; errors return 503',async t=>{
 const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base=`http://127.0.0.1:${server.address().port}`;
 const result=await (await fetch(base+'/api/pois')).json();assert.equal(result.pois.filter(p=>!p.event).length,593);assert.equal(result.pois.filter(p=>p.event).length,24);
 const events=await (await fetch(base+'/api/pois?dataset=event')).json();assert.equal(events.dataset,'event');assert.equal(events.pois.length,24);assert(events.pois.every(p=>p.event));
 const legacy=await (await fetch(base+'/api/pois?dataset=legacy')).json();assert.equal(legacy.pois.length,1677);assert(legacy.pois.some(p=>p.simulations.length));
 const css=await fetch(base+'/app.css');assert.equal(css.status,200);assert.match(css.headers.get('content-type'),/text\/css/);
 assert.equal((await fetch(base+'/poi-data.js')).status,404);
 const bad=createServer({dataDirectory:'/nonexistent/multi-poi-test'});await new Promise(resolve=>bad.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>bad.close(resolve)));
 assert.equal((await fetch(`http://127.0.0.1:${bad.address().port}/api/pois`)).status,503);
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
});
test('event_lalin.json mentah tanpa bearing: bearing diambil dari tabel ruas × jalur',async()=>{
 const r=normalizeEvents(JSON.parse(await readFile(path.join(dataDirectory,'event-lalin.json'),'utf8')));
 assert.equal(r.valid,24);assert(r.pois.every(p=>p.bearingSource==='tabel'));
 const by=k=>r.pois.find(p=>p.id===k);
 assert.equal(by('135453').bearing,292); // Kualanamu-Tebing Tinggi B
 assert.equal(by('135548').bearing,243); // 'Semarang - Batang' B
 assert.equal(by('36975').bearing,117);  // 'JORR 2 Serpong-Cinere' A
 assert.equal(by('135946').bearing,355); // Gempol-Pandaan B
 assert.equal(r.pois.filter(p=>p.bearing===null).length,0);
 assert.equal(normalizeEvents({data:{gangguan_lalin:[{nama_ruas:'Surabaya-Gempol',jalur:'A',lat:-7,lon:112,bearing:null}]}}).pois[0].bearing,null);
});
