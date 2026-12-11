'use strict';
// Tampilan responsif: legenda bisa dibuka/tutup, dan di layar sempit panel samping menjadi lembar bawah (bottom sheet).
(()=>{
 const $=id=>document.getElementById(id);
 const mobile=window.matchMedia('(max-width:760px)');

 // ---- Legenda show/hide (pilihan disimpan di browser; default tertutup di HP) ----
 const legend=$('mapLegend'),legendBtn=$('legendToggle'),KEY='legendOpen';
 function setLegend(open,save){legend.classList.toggle('collapsed',!open);legendBtn.setAttribute('aria-expanded',String(open));legendBtn.title=open?'Sembunyikan legenda':'Tampilkan legenda';if(save)try{localStorage.setItem(KEY,open?'1':'0');}catch{}}
 let saved=null;try{saved=localStorage.getItem(KEY);}catch{}
 setLegend(saved===null?!mobile.matches:saved==='1',false);
 legendBtn.onclick=()=>setLegend(legend.classList.contains('collapsed'),true);

 // ---- Panel samping sebagai bottom sheet di HP ----
 const panel=$('sidePanel'),toggle=$('panelToggle');
 function setPanel(open){document.body.classList.toggle('panel-open',open);toggle.setAttribute('aria-expanded',String(open));toggle.textContent=open?'✕ Peta':'☰ Panel';}
 toggle.onclick=()=>setPanel(!document.body.classList.contains('panel-open'));
 $('panelClose').onclick=()=>setPanel(false);
 // Tombol yang menuju peta (fokus hasil, pilih titik di peta, mulai simulasi) menutup panel agar peta terlihat.
 panel.addEventListener('click',e=>{if(!mobile.matches)return;const b=e.target.closest('#fit,#simPickOrigin,#simPickDest,#mockPick,#simPlay,#raPick,#raAim');if(b)setTimeout(()=>setPanel(false),0);});
 mobile.addEventListener('change',()=>setPanel(false));
 if(location.hash==='#panel')setPanel(true);
})();
