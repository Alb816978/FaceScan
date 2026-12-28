// Notifica delle 15:30 e scambio dei recap tra amici.
// Un solo Durable Object, con istanze separate: "vapid", "p:<telefono>", "a:<amicizia>".
// Foto, nomi e date degli amici arrivano gia' cifrati: la chiave sta solo nel link d'invito.
import { DurableObject } from "cloudflare:workers";
import type { DurableObjectNamespace } from "@cloudflare/workers-types";

type Env = { ROOMS: DurableObjectNamespace };
type Lato = "a" | "b";
type Persona = { hash: string; nome: string };
type Recap = { anno: number; n: number; meta: string };
type Telefono = { endpoint: string; tz: string; prove: number };

const GIORNO = 86_400_000;
const MAX_FOTO = 366;
const MAX_BYTE = 120_000;
const enc = new TextEncoder();

const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
const no = (status: number, errore: string) => json({ errore }, status);
const b64 = (b: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const sha = async (s: string) => b64(await crypto.subtle.digest("SHA-256", enc.encode(s)));
const testo = (v: unknown, max: number): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;

/** Solo i veri servizi di notifica dei browser, mai indirizzi qualunque. */
export function servizioValido(endpoint: unknown): endpoint is string {
  if (!testo(endpoint, 1024)) return false;
  try {
    const u = new URL(endpoint);
    return (
      u.protocol === "https:" &&
      u.port === "" &&
      /^(fcm\.googleapis\.com|web\.push\.apple\.com|([a-z0-9-]+\.)+(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))$/.test(
        u.hostname,
      )
    );
  } catch {
    return false;
  }
}

/** Prossime 15:30 nel fuso del telefono, anche quando cambia l'ora legale. */
export function prossime1530(tz: string, ora = Date.now()): number {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  const locale = (t: number) => {
    const p: Record<string, number> = {};
    for (const x of f.formatToParts(t)) p[x.type] = Number(x.value);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  };
  const oggi = new Date(locale(ora));
  for (let g = 0; g < 3; g++) {
    const voluta = Date.UTC(oggi.getUTCFullYear(), oggi.getUTCMonth(), oggi.getUTCDate() + g, 15, 30);
    let t = voluta;
    for (let i = 0; i < 3; i++) t += voluta - locale(t);
    if (t > ora + 1000) return t;
  }
  return ora + GIORNO;
}

export class Rooms extends DurableObject<Env> {
  quando(tz: string) {
    return prossime1530(tz);
  }

  async fetch(req: Request): Promise<Response> {
    const u = new URL(req.url);
    const [tipo, ...resto] = u.pathname.slice(1).split("/");
    if (tipo === "vapid") return json(await this.vapid());
    if (tipo === "telefono") return this.telefono(req, resto[0]);
    if (tipo === "amici") return this.amici(req, resto);
    return no(404, "niente");
  }

  /* ---- chiavi del sito per le notifiche: create una volta, restano qui ---- */
  private vapid() {
    return this.ctx.blockConcurrencyWhile(async () => {
      let k = await this.ctx.storage.get<{ pub: string; priv: JsonWebKey }>("vapid");
      if (!k) {
        const p = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
          "sign",
          "verify",
        ])) as CryptoKeyPair;
        k = {
          pub: b64((await crypto.subtle.exportKey("raw", p.publicKey)) as ArrayBuffer),
          priv: (await crypto.subtle.exportKey("jwk", p.privateKey)) as JsonWebKey,
        };
        await this.ctx.storage.put("vapid", k);
      }
      return k;
    });
  }

  /* ---- un telefono iscritto ---- */
  private async telefono(req: Request, cosa: string) {
    const s = this.ctx.storage;
    if (cosa === "togli") {
      await s.deleteAlarm();
      await s.deleteAll();
      return json({ ok: true });
    }
    if (cosa === "metti") {
      const { endpoint, tz } = (await req.json()) as Telefono;
      await s.put("tel", { endpoint, tz, prove: 0 });
      const t = this.quando(tz);
      await s.setAlarm(t);
      return json({ ok: true, prossima: t });
    }
    const tel = await s.get<Telefono>("tel");
    if (!tel) return no(404, "non iscritto");
    const ultima = (await s.get<number>("prova")) ?? 0;
    if (Date.now() - ultima < 20_000) return no(429, "aspetta");
    await s.put("prova", Date.now());
    const stato = await this.invia(tel);
    if (stato === 404 || stato === 410) await s.deleteAll();
    return json({ ok: stato >= 200 && stato < 300, stato });
  }

  /** Notifica senza contenuto: il testo lo scrive il telefono. */
  private async invia(tel: Telefono): Promise<number> {
    const v = this.env.ROOMS.get(this.env.ROOMS.idFromName("vapid"));
    const k = (await (await v.fetch("https://do/vapid")).json()) as { pub: string; priv: JsonWebKey };
    const chiave = await crypto.subtle.importKey(
      "jwk",
      k.priv,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
    const corpo =
      b64(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" }))) +
      "." +
      b64(
        enc.encode(
          JSON.stringify({
            aud: new URL(tel.endpoint).origin,
            exp: Math.floor(Date.now() / 1000) + 12 * 3600,
            sub: "https://la-mia-sagoma.higgsfield.app",
          }),
        ),
      );
    const firma = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      chiave,
      enc.encode(corpo),
    );
    try {
      const r = await fetch(tel.endpoint, {
        method: "POST",
        redirect: "manual",
        headers: {
          TTL: "21600",
          Urgency: "high",
          Authorization: `vapid t=${corpo}.${b64(firma)}, k=${k.pub}`,
        },
      });
      await r.body?.cancel();
      return r.status;
    } catch {
      return 599;
    }
  }

  async alarm() {
    const s = this.ctx.storage;
    const tel = await s.get<Telefono>("tel");
    if (!tel) return this.scadenza();
    // Prima si fissa domani, cosi' un errore non ferma i giorni dopo.
    await s.setAlarm(this.quando(tel.tz));
    const stato = await this.invia(tel);
    if (stato === 404 || stato === 410) {
      await s.deleteAlarm();
      await s.deleteAll();
    } else if ((stato >= 500 || stato === 429) && tel.prove < 3) {
      await s.put("tel", { ...tel, prove: tel.prove + 1 });
      await s.setAlarm(Date.now() + 5 * 60_000);
    } else if (tel.prove) await s.put("tel", { ...tel, prove: 0 });
  }

  /* ---- un'amicizia: due persone, a invita e b accetta ---- */
  private async svuota(lato: Lato) {
    const s = this.ctx.storage;
    await s.delete("r:" + lato);
    for (;;) {
      const k = [...(await s.list({ prefix: `f:${lato}:`, limit: 100 })).keys()];
      if (!k.length) return;
      await s.delete(k);
    }
  }

  private async scadenza() {
    const s = this.ctx.storage;
    if (!(await s.get("b"))) return s.deleteAll(); // invito mai accettato
    await this.svuota("a"); // recap vecchi
    await this.svuota("b");
  }

  private async amici(req: Request, [azione, x, y]: string[]) {
    const s = this.ctx.storage;
    const a = await s.get<Persona>("a");
    const b = await s.get<Persona>("b");

    if (azione === "crea" || azione === "accetta") {
      const d = (await req.json().catch(() => null)) as { token?: unknown; nome?: unknown } | null;
      if (!d || !testo(d.token, 64) || d.token.length < 20 || !testo(d.nome, 400))
        return no(400, "dati");
      const p = { hash: await sha(d.token), nome: d.nome };
      if (azione === "crea") {
        if (a) return no(409, "esiste");
        await s.put("a", p);
        await s.setAlarm(Date.now() + 30 * GIORNO);
        return json({ ok: true });
      }
      if (!a) return no(404, "scaduto");
      if (p.hash === a.hash) return no(409, "tuo");
      if (b && b.hash !== p.hash) return no(409, "usato");
      if (!b) {
        await s.put("b", p);
        await s.deleteAlarm();
      }
      return json({ ok: true, altro: a.nome });
    }

    if (!a) return no(404, "scaduto");
    if (azione === "invito") return b ? no(409, "usato") : json({ nome: a.nome });

    const h = await sha((req.headers.get("authorization") ?? "").replace(/^Bearer /, ""));
    const io: Lato | null = h === a.hash ? "a" : b && h === b.hash ? "b" : null;
    if (!io) return no(403, "no");
    const altro: Lato = io === "a" ? "b" : "a";

    if (azione === "togli") {
      await s.deleteAlarm();
      await s.deleteAll();
      return json({ ok: true });
    }
    if (azione === "stato") {
      return json({
        altro: (io === "a" ? b : a)?.nome ?? null,
        recap: (await s.get<Recap>("r:" + altro)) ?? null,
        oggi: (await s.get<string>("o:" + altro)) ?? null,
        mio: (await s.get<Recap>("r:" + io))?.anno ?? null,
      });
    }
    if (!b) return no(409, "attesa");

    if (azione === "oggi") {
      // Giorni fatti nella sfida, cifrati: qui non si possono leggere.
      const d = (await req.json().catch(() => null)) as { dato?: unknown } | null;
      if (!d || (d.dato !== null && !testo(d.dato, 1000))) return no(400, "dati");
      if (d.dato === null) await s.delete("o:" + io);
      else await s.put("o:" + io, d.dato);
      return json({ ok: true });
    }

    const i = Number(y);
    if (azione === "foto") {
      if (!Number.isInteger(i) || i < 0 || i >= MAX_FOTO) return no(400, "numero");
      if (req.method === "GET") {
        const r = await s.get<Recap>("r:" + altro);
        const f = r && String(r.anno) === x ? await s.get<ArrayBuffer>(`f:${altro}:${i}`) : null;
        return f
          ? new Response(f, {
              headers: { "content-type": "application/octet-stream", "cache-control": "no-store" },
            })
          : no(404, "foto");
      }
      const c = await req.arrayBuffer();
      if (!c.byteLength || c.byteLength > MAX_BYTE) return no(413, "grande");
      await s.put(`f:${io}:${i}`, c);
      return json({ ok: true });
    }
    if (azione === "inizio") {
      await this.svuota(io);
      return json({ ok: true });
    }
    if (azione === "fine") {
      const d = (await req.json().catch(() => null)) as { n?: unknown; meta?: unknown } | null;
      const n = Number(d?.n);
      const anno = Number(x);
      if (!d || !testo(d.meta, 20_000) || !(n > 1 && n <= MAX_FOTO) || !(Number.isInteger(anno) && anno > 2000 && anno < 100_000_000))
        return no(400, "dati");
      const ci = (await s.list({ prefix: `f:${io}:` })).size;
      if (ci !== n) return no(409, "incompleto");
      await s.put("r:" + io, { anno, n, meta: d.meta });
      await s.setAlarm(Date.now() + 90 * GIORNO);
      return json({ ok: true });
    }
    return no(404, "niente");
  }
}

/** Risponde alle richieste /api/ del sito; null per tutto il resto. */
export async function api(req: Request, env: Env): Promise<Response | null> {
  const u = new URL(req.url);
  const m = /^\/api\/(notifiche|amici)(?:\/(.*))?$/.exec(u.pathname);
  if (!m) return null;
  if (!env.ROOMS) return no(503, "non pronto");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTE + 1000) return no(413, "grande");
  const chiama = (nome: string, percorso: string, init?: RequestInit) =>
    env.ROOMS.get(env.ROOMS.idFromName(nome)).fetch(
      "https://do/" + percorso,
      init as never,
    ) as unknown as Promise<Response>;

  if (m[1] === "notifiche") {
    if (m[2] === "chiave" && req.method === "GET") {
      const { pub } = (await (await chiama("vapid", "vapid")).json()) as { pub: string };
      return json({ chiave: pub });
    }
    const cosa = m[2] ?? "";
    if (req.method !== "POST" || !["metti", "togli", "prova"].includes(cosa)) return no(404, "niente");
    const d = (await req.json().catch(() => null)) as { endpoint?: unknown; tz?: unknown } | null;
    if (!d || !servizioValido(d.endpoint)) return no(400, "indirizzo");
    let tz = testo(d.tz, 60) ? d.tz : "Europe/Rome";
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
    } catch {
      tz = "Europe/Rome";
    }
    return chiama("p:" + (await sha(d.endpoint)), "telefono/" + cosa, {
      method: "POST",
      body: JSON.stringify({ endpoint: d.endpoint, tz }),
    });
  }

  const [id, azione = "", x = "", y = ""] = (m[2] ?? "").split("/");
  const metodo: Record<string, string> = {
    crea: "POST",
    accetta: "POST",
    togli: "POST",
    inizio: "POST",
    fine: "POST",
    oggi: "POST",
    invito: "GET",
    stato: "GET",
  };
  const ok = azione === "foto" ? /^(GET|PUT)$/.test(req.method) : metodo[azione] === req.method;
  if (!/^[\w-]{22}$/.test(id) || !ok) return no(404, "niente");
  return chiama("a:" + id, ["amici", azione, x, y].map(encodeURIComponent).join("/"), {
    method: req.method,
    headers: { authorization: req.headers.get("authorization") ?? "" },
    body: req.method === "GET" ? undefined : await req.arrayBuffer(),
  });
}
