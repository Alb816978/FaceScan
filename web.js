/* Installazione, uso senza internet e promemoria */
{
const $=i=>document.getElementById(i),dentro=matchMedia("(display-mode: standalone)").matches||navigator.standalone===true,ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform=="MacIntel"&&navigator.maxTouchPoints>1);
if("serviceWorker"in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});
let invito=null;const mostra=()=>{$("installa").hidden=dentro;$("ios").hidden=!ios;$("altri").hidden=ios;$("metti").hidden=!invito};
addEventListener("beforeinstallprompt",e=>{e.preventDefault();invito=e;mostra()});addEventListener("appinstalled",()=>{$("installa").hidden=true});
$("metti").onclick=async()=>{const e=invito;invito=null;await e?.prompt();mostra()};mostra();
/* conteggi anonimi: partono solo numeri ("una visita", "una foto"), mai chi, mai quale foto */
const L=localStorage,leggi=()=>{try{return JSON.parse(L.getItem("conta"))||{}}catch(e){return{}}},no=()=>navigator.globalPrivacyControl||navigator.doNotTrack=="1"||L.getItem("noconta")=="1";let parte=0;
const manda=async()=>{const q=leggi();if(parte||!Object.keys(q).length)return;parte=1;try{const r=await fetch("/api/conta",{method:"POST",body:JSON.stringify(q),keepalive:true});if(r.ok||r.status==400){const o=leggi();for(const k in q)if(!(o[k]-=q[k]))delete o[k];L.setItem("conta",JSON.stringify(o))}}catch(e){}parte=0};
const segna=(...k)=>{try{if(no()){L.removeItem("conta");return}const q=leggi();for(const x of k)q[x]=Math.min(20,(q[x]||0)+1);L.setItem("conta",JSON.stringify(q));manda()}catch(e){}};
/* su iPhone Safari e l'app nella schermata Home hanno memorie separate: in Safari il dispositivo vale solo da quando lo si usa davvero, cosi' chi apre l'invito e poi installa l'app conta uno */
const safari=(/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1))&&!navigator.standalone;
const dispositivo=()=>{const k=[],d=new Date(),g=d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"),primo=L.getItem("primo");if(safari&&!primo&&L.getItem("uso")!="1")return k;if(!primo){L.setItem("primo",g);k.push("n")}if(L.getItem("ultimo")!=g){L.setItem("ultimo",g);k.push("p")}
 const eta=primo?Math.round((new Date(g)-new Date(primo))/864e5):0;for(const n of[7,14,30])if(eta>=n&&!L.getItem("d"+n)){L.setItem("d"+n,"1");k.push("d"+n)}return k};
const visita=()=>{try{if(!no())segna("v",...dispositivo())}catch(e){}};
document.addEventListener("conta",e=>{try{if(no())return;L.setItem("uso","1");segna(e.detail,...dispositivo())}catch(x){}});visita();let via=Date.now();document.addEventListener("visibilitychange",()=>{if(document.hidden)via=Date.now();else if(Date.now()-via>18e5)visita()});
}
