/* Installazione, uso senza internet e promemoria */
{
const $=i=>document.getElementById(i),dentro=matchMedia("(display-mode: standalone)").matches||navigator.standalone===true,ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform=="MacIntel"&&navigator.maxTouchPoints>1);
if("serviceWorker"in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});
let invito=null;const mostra=()=>{$("installa").hidden=dentro;$("ios").hidden=!ios;$("altri").hidden=ios;$("metti").hidden=!invito};
addEventListener("beforeinstallprompt",e=>{e.preventDefault();invito=e;mostra()});addEventListener("appinstalled",()=>{$("installa").hidden=true});
$("metti").onclick=async()=>{const e=invito;invito=null;await e?.prompt();mostra()};mostra();
}
