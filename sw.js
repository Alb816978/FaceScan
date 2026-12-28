const V="sagoma-fce681448f",FILE=["./","index.html","archivio.js","web.js","vision.js","loader.js","wasm.js","face.js","manifest.webmanifest","icona-192.png","icona-512.png","promemoria.ics","privacy.html"];
self.addEventListener("install",e=>e.waitUntil(caches.open(V).then(c=>c.addAll(FILE.map(f=>new Request(f,{cache:"reload"})))).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith("sagoma-")&&x!=V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{if(e.request.method!="GET"||new URL(e.request.url).origin!=location.origin)return;e.respondWith(caches.open(V).then(c=>c.match(e.request,{ignoreSearch:true})).then(r=>r||fetch(e.request)))});
