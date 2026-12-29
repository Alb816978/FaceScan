// Notifica delle 15:30 e scambio dei recap tra amici.
// Un solo Durable Object, con istanze separate: "vapid", "p:<telefono>", "a:<amicizia>".
// Foto, nomi e date degli amici arrivano gia' cifrati: la chiave sta solo nel link d'invito.
import { DurableObject } from "cloudflare:workers";
import type { DurableObjectNamespace } from "@cloudflare/workers-types";

type Env = { ROOMS: DurableObjectNamespace };
type Lato = "a" | "b";
/** Nome utente: impronta del segreto di chi lo ha e chiave pubblica per scrivergli una richiesta. */
type Utente = { hash: string; pub: string };
type Persona = { hash: string; nome: string };
type Recap = { anno: number; n: number; meta: string };
type Telefono = { endpoint: string; tz: string; prove: number; ora?: string };
type Numeri = Record<string, number>;
type Motivo = { tipo: "promemoria" | "messaggio" | "richiesta"; id: string };
type Messaggio = { n: number; da: Lato; t: number; c: string };
/**
 * Codice creatore: quali titoli apre, quante persone possono usarlo, per quanti giorni restano
 * aperti (dur) e fino a quando si puo' usare (scade). 0 = senza limite. Chi l'ha gia' usato sta
 * a parte, in "k:<codice>:<impronta>", con il momento del primo uso.
 */
type Codice = { piani: number[]; max: number; n: number; t: number; dur?: number; scade?: number; chi?: string[] };
type Accesso = { sale: string; hash: string };

const GIORNO = 86_400_000;
const MAX_FOTO = 366;
const MAX_BYTE = 120_000;
const MAX_MESSAGGI = 300;
const numero = (n: number) => String(n).padStart(9, "0");
const enc = new TextEncoder();
/** Impronta del codice usa e getta che attiva il pannello. Il codice non e' qui e da questa non si ricava. */
const ATTIVAZIONE = "GG0jtc7TNHF8iCAQSCZZIVtGj4rIUHfSHEvBGsWpDm8";
const SESSIONE = 30 * GIORNO;
/** v visite, p persone, n nuove, f foto, s periodi, r premi, d7/d14/d30 chi torna. */
const DAL_TELEFONO = [
  ...["v", "p", "n", "f", "s", "r", "d1", "d3", "d7", "d14", "d30"],
  // tipo di dispositivo, app installata, traguardi (periodo iniziato, 1, 3, 7, 30, 100 foto)
  ...["ti", "ta", "tc", "app", "pf", "k0", "k1", "k3", "k7", "k30", "k100"],
  // fotocamera aperta o bloccata, foto rifatte o eliminate, recap visti, video e copie salvati
  ...["o", "z", "re", "x", "w", "vs", "cs"],
  // inviti creati e aperti, recap mandati, promemoria, messaggi
  ...["i", "ai", "rm", "ps", "mc", "st"],
  // titoli raggiunti invitando 1, 2, 5, 10 amici
  ...["l1", "l2", "l5", "l10"],
  ...Array.from({ length: 11 }, (_, i) => "m" + (i + 2)),
];
const PIANI = [1, 2, 5, 10];
const UTENTE = /^[a-z0-9._]{3,20}$/;
const RISERVATI = /^(admin|faceday|creatore|creator|support|assistenza|staff)/;
const MAX_RICHIESTE = 30;
/** 3 numeri e poi 7 lettere. */
const CODICE = /^\d{3}[A-Z]{7}$/;
const oggiRoma = (t = Date.now()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(t);
const giornoPrima = (g: string, n: number) =>
  new Date(Date.parse(g + "T12:00:00Z") - n * GIORNO).toISOString().slice(0, 10);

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

/** Prossima ora scelta (di solito 15:30) nel fuso del telefono, anche quando cambia l'ora legale. */
export function prossime1530(tz: string, ora = Date.now(), scelta = "15:30"): number {
  const [hh, mm] = scelta.split(":").map(Number);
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
    const voluta = Date.UTC(oggi.getUTCFullYear(), oggi.getUTCMonth(), oggi.getUTCDate() + g, hh, mm);
    let t = voluta;
    for (let i = 0; i < 3; i++) t += voluta - locale(t);
    if (t > ora + 1000) return t;
  }
  return ora + GIORNO;
}

export class Rooms extends DurableObject<Env> {
  quando(tz: string, ora?: string) {
    return prossime1530(tz, Date.now(), ora);
  }

  /** Tentativi recenti per indirizzo: solo in memoria, un minuto, mai salvati. */
  private recenti = new Map<string, number>();
  private minuto = 0;

  async fetch(req: Request): Promise<Response> {
    const u = new URL(req.url);
    const [tipo, ...resto] = u.pathname.slice(1).split("/");
    if (tipo === "vapid") return json(await this.vapid());
    if (tipo === "telefono") return this.telefono(req, resto[0]);
    if (tipo === "amici") return this.amici(req, resto);
    if (tipo === "utenti") return this.utenti(req, resto[0]);
    if (tipo === "conta") return this.conta(req);
    if (tipo === "codice") return this.usaCodice(req);
    if (tipo === "admin") return this.admin(req, resto[0]);
    return no(404, "niente");
  }

  /* ---- conteggi: solo somme per giorno, nessun dato su chi ---- */
  private async conta(req: Request) {
    const ip = req.headers.get("x-ip");
    if (ip) {
      const m = Math.floor(Date.now() / 60_000);
      if (m !== this.minuto) {
        this.minuto = m;
        this.recenti.clear();
      }
      const n = (this.recenti.get(ip) ?? 0) + 1;
      this.recenti.set(ip, n);
      if (n > 30) return no(429, "aspetta");
    }
    const d = (await req.json()) as Numeri;
    const s = this.ctx.storage;
    const g = oggiRoma();
    const riga = (await s.get<Numeri>("g:" + g)) ?? {};
    const tot = (await s.get<Numeri>("tot")) ?? {};
    // Visite e foto anche per ora del giorno (ora italiana).
    const ora = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Europe/Rome",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(Date.now());
    if (d.v) d["hv" + ora] = d.v;
    if (d.f) d["hf" + ora] = d.f;
    for (const [k, v] of Object.entries(d)) {
      riga[k] = (riga[k] ?? 0) + v;
      tot[k] = Math.max(0, (tot[k] ?? 0) + v);
    }
    await s.put("g:" + g, riga);
    await s.put("tot", tot);
    return json({ ok: true });
  }

  /* ---- codici creatore: li crea il pannello, chi li scrive nel Profilo apre quei titoli ---- */
  /** Quante volte in questo minuto; solo in memoria. */
  private volte(chi: string) {
    const m = Math.floor(Date.now() / 60_000);
    if (m !== this.minuto) {
      this.minuto = m;
      this.recenti.clear();
    }
    const n = (this.recenti.get(chi) ?? 0) + 1;
    this.recenti.set(chi, n);
    return n;
  }

  private async usaCodice(req: Request) {
    if (this.volte("c" + (req.headers.get("x-ip") ?? "?")) > 8) return no(429, "aspetta");
    const d = (await req.json()) as { codice: string; chi: string };
    // Impronta prima di leggere: da qui in poi due richieste insieme non si sovrappongono.
    const chi = await sha(d.chi);
    const s = this.ctx.storage;
    const c = await s.get<Codice>("c:" + d.codice);
    if (!c) return no(404, "codice");
    const segno = `k:${d.codice}:${chi}`;
    let da = c.chi?.includes(chi) ? c.t : await s.get<number>(segno);
    if (!da) {
      if (c.scade && Date.now() > c.scade) return no(410, "scaduto");
      if (c.max && c.n >= c.max) return no(409, "usato");
      da = Date.now();
      c.n++;
      await s.put("c:" + d.codice, c);
      await s.put(segno, da);
    }
    // Riscriverlo non allunga il tempo: conta dal primo uso.
    const fino = c.dur ? da + c.dur * GIORNO : 0;
    if (fino && Date.now() > fino) return no(410, "finito");
    return json({ piani: c.piani, fino });
  }

  private async codici(req: Request, cosa: string) {
    const s = this.ctx.storage;
    let nuovo = "";
    if (cosa !== "codici") {
      const d = (await req.json().catch(() => null)) as {
        codice?: unknown;
        piani?: unknown;
        max?: unknown;
        dur?: unknown;
        valido?: unknown;
      } | null;
      if (!d) return no(400, "dati");
      if (cosa === "togli") {
        if (typeof d.codice !== "string" || !CODICE.test(d.codice)) return no(400, "dati");
        await s.delete("c:" + d.codice);
        for (;;) {
          const k = [...(await s.list({ prefix: `k:${d.codice}:`, limit: 100 })).keys()];
          if (!k.length) break;
          await s.delete(k);
        }
      } else {
        const piani = PIANI.filter((p) => Array.isArray(d.piani) && d.piani.includes(p));
        const max = Number(d.max);
        const dur = Number(d.dur ?? 0);
        const valido = Number(d.valido ?? 0);
        const giorniOk = (n: number) => Number.isInteger(n) && n >= 0 && n <= 3650;
        if (!giorniOk(dur) || !giorniOk(valido)) return no(400, "giorni");
        if (!piani.length || !Number.isInteger(max) || max < 0 || max > 1000) return no(400, "dati");
        let codice = d.codice;
        if (!codice) {
          // Il resto della divisione sbilancia di pochissimo: qui non conta.
          const r = crypto.getRandomValues(new Uint32Array(8));
          codice = String(r[0] % 1000).padStart(3, "0");
          for (let i = 1; i < 8; i++) codice += "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[r[i] % 26];
        }
        if (typeof codice !== "string" || !CODICE.test(codice)) return no(400, "formato");
        if (await s.get("c:" + codice)) return no(409, "esiste");
        if ((await s.list({ prefix: "c:" })).size >= 500) return no(409, "troppi");
        await s.put("c:" + codice, {
          piani,
          max,
          n: 0,
          t: Date.now(),
          dur,
          scade: valido ? Date.now() + valido * GIORNO : 0,
        } satisfies Codice);
        nuovo = codice;
      }
    }
    const l = (await s.list<Codice>({ prefix: "c:" })) as Map<string, Codice>;
    return json({
      nuovo,
      codici: [...l]
        .map(([k, { piani, max, n, t, dur = 0, scade = 0 }]) => ({ codice: k.slice(2), piani, max, n, t, dur, scade }))
        .sort((a, b) => b.t - a.t),
    });
  }

  private async segna(d: Numeri) {
    try {
      const c = this.env.ROOMS.get(this.env.ROOMS.idFromName("conta"));
      const r = await c.fetch("https://do/conta", { method: "POST", body: JSON.stringify(d) });
      await r.body?.cancel();
    } catch {
      // un conteggio perso non deve fermare il resto
    }
  }

  /* ---- pannello: una sola persona, con password scelta da lei ---- */
  private async impasta(password: string, sale: string) {
    const k = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, [
      "deriveBits",
    ]);
    return b64(
      await crypto.subtle.deriveBits(
        { name: "PBKDF2", hash: "SHA-256", salt: enc.encode(sale), iterations: 100_000 },
        k,
        256,
      ),
    );
  }

  private async apriSessione() {
    const t = b64(crypto.getRandomValues(new Uint8Array(32)));
    await this.ctx.storage.put("s:" + (await sha(t)), Date.now() + SESSIONE);
    const r = json({ ok: true });
    r.headers.set(
      "set-cookie",
      `faceday_admin=${t}; Path=/api/admin; Max-Age=${SESSIONE / 1000}; HttpOnly; Secure; SameSite=Strict`,
    );
    return r;
  }

  private async admin(req: Request, cosa: string) {
    const s = this.ctx.storage;
    if (cosa === "attiva" || cosa === "entra") {
      if (cosa === "entra") {
        // Sale prima del controllo, cosi' tante prove insieme non lo saltano.
        // L'attivazione non conta: il codice e' troppo lungo da indovinare.
        const f = (await s.get<{ n: number; t: number }>("errori")) ?? { n: 0, t: 0 };
        const n = Date.now() - f.t > 60 * 60_000 ? 0 : f.n;
        // La password puo' essere corta: 5 errori e si aspetta un'ora.
        if (n >= 5) return no(429, "aspetta");
        await s.put("errori", { n: n + 1, t: Date.now() });
      }
      const d = (await req.json().catch(() => null)) as {
        codice?: unknown;
        password?: unknown;
      } | null;
      if (!d || !testo(d.password, 200)) return no(400, "dati");
      if (cosa === "attiva") {
        if (!testo(d.codice, 100) || (await sha(d.codice)) !== ATTIVAZIONE) return no(403, "codice");
        if ((await s.get("attivato")) === ATTIVAZIONE) return no(403, "codice");
        if (d.password.length < 8) return no(400, "corta");
        await s.put("attivato", ATTIVAZIONE);
        const sale = b64(crypto.getRandomValues(new Uint8Array(16)));
        await s.put("accesso", { sale, hash: await this.impasta(d.password, sale) });
        const vecchie = [...(await s.list({ prefix: "s:" })).keys()];
        for (const k of vecchie) await s.delete(k);
      } else {
        const a = await s.get<Accesso>("accesso");
        if (!a || (await sha(await this.impasta(d.password, a.sale))) !== (await sha(a.hash)))
          return no(403, "password");
      }
      await s.delete("errori");
      return this.apriSessione();
    }
    const t = /(?:^|;\s*)faceday_admin=([\w-]{43})(?:;|$)/.exec(req.headers.get("cookie") ?? "")?.[1];
    const chiave = t ? "s:" + (await sha(t)) : "";
    const scade = chiave ? await s.get<number>(chiave) : undefined;
    if (!scade || scade < Date.now()) {
      if (scade) await s.delete(chiave);
      return no(401, "entra");
    }
    if (cosa === "esci") {
      await s.delete(chiave);
      const r = json({ ok: true });
      r.headers.set(
        "set-cookie",
        "faceday_admin=; Path=/api/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict",
      );
      return r;
    }
    if (cosa === "codici" || cosa === "crea" || cosa === "togli") return this.codici(req, cosa);
    if (cosa !== "numeri") return no(404, "niente");
    const righe = (await s.list<Numeri>({ prefix: "g:" })) as Map<string, Numeri>;
    const oggi = oggiRoma();
    const giorni = Array.from({ length: 90 }, (_, i) => {
      const g = giornoPrima(oggi, 89 - i);
      return { g, ...righe.get("g:" + g) };
    });
    // Persone nuove arrivate da almeno 7, 14, 30 giorni: servono per la percentuale di chi torna.
    const base: Numeri = {};
    for (const n of [1, 3, 7, 14, 30]) {
      const fino = "g:" + giornoPrima(oggi, n);
      base[n] = 0;
      for (const [k, r] of righe) if (k <= fino) base[n] += r.n ?? 0;
    }
    const dal = [...righe.keys()][0]?.slice(2) ?? null;
    // I record guardano tutta la storia, non solo gli ultimi 90 giorni.
    const migliore = (k: string) => {
      let m: { g: string; n: number } | null = null;
      for (const [g, r] of righe) if ((r[k] ?? 0) > (m?.n ?? 0)) m = { g: g.slice(2), n: r[k] };
      return m;
    };
    const record = { v: migliore("v"), p: migliore("p"), f: migliore("f") };
    const conFoto = [...righe.values()].filter((r) => r.f > 0).length;
    return json({ record, conFoto, quanti: righe.size, giorni, tot: (await s.get<Numeri>("tot")) ?? {}, base, dal });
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
      if (await s.get("contato")) await this.segna({ t: -1 });
      await s.deleteAlarm();
      await s.deleteAll();
      return json({ ok: true });
    }
    if (cosa === "metti") {
      const { endpoint, tz, ora } = (await req.json()) as Telefono;
      await s.put("tel", { endpoint, tz, ora, prove: 0 });
      if (!(await s.get("contato"))) {
        await s.put("contato", true);
        await this.segna({ t: 1 });
      }
      const t = this.quando(tz, ora);
      await s.setAlarm(t);
      return json({ ok: true, prossima: t });
    }
    const tel = await s.get<Telefono>("tel");
    if (!tel) return no(404, "non iscritto");
    if (cosa === "motivo") {
      const m = (await s.get<Motivo[]>("motivi")) ?? [];
      if (m.length) await s.delete("motivi");
      return json({ motivi: m });
    }
    if (cosa === "avvisa") {
      const nuovo = (await req.json()) as Motivo;
      const m = ((await s.get<Motivo[]>("motivi")) ?? []).filter(
        (x) => x.tipo !== nuovo.tipo || x.id !== nuovo.id,
      );
      await s.put("motivi", [...m, nuovo].slice(-10));
      const stato = await this.invia(tel);
      if (stato === 404 || stato === 410) {
        if (await s.get("contato")) await this.segna({ t: -1 });
        await s.deleteAlarm();
        await s.deleteAll();
      }
      return json({ ok: stato >= 200 && stato < 300 });
    }
    const ultima = (await s.get<number>("prova")) ?? 0;
    if (Date.now() - ultima < 20_000) return no(429, "aspetta");
    await s.put("prova", Date.now());
    const stato = await this.invia(tel);
    if (stato === 404 || stato === 410) {
      if (await s.get("contato")) await this.segna({ t: -1 });
      await s.deleteAlarm();
      await s.deleteAll();
    }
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
    await s.setAlarm(this.quando(tel.tz, tel.ora));
    const stato = await this.invia(tel);
    if (stato === 404 || stato === 410) {
      if (await s.get("contato")) await this.segna({ t: -1 });
      await s.deleteAlarm();
      await s.deleteAll();
    } else if ((stato >= 500 || stato === 429) && tel.prove < 3) {
      await s.put("tel", { ...tel, prove: tel.prove + 1 });
      await s.setAlarm(Date.now() + 5 * 60_000);
    } else if (tel.prove) await s.put("tel", { ...tel, prove: 0 });
  }

  /* ---- un nome utente: lo sceglie chi vuole farsi trovare. Le richieste arrivano cifrate per lui ---- */
  private async utenti(req: Request, azione: string) {
    const s = this.ctx.storage;
    const d = (req.method === "POST" ? await req.json().catch(() => null) : {}) as Record<
      string,
      unknown
    > | null;
    if (!d) return no(400, "dati");
    const ip = req.headers.get("x-ip") ?? "?";
    const h = await sha((req.headers.get("authorization") ?? "").replace(/^Bearer /, ""));
    const u = await s.get<Utente>("u");
    // Un nome non usato per sei mesi torna libero.
    const vivo = () => s.setAlarm(Date.now() + 180 * GIORNO);

    if (azione === "prendi") {
      if (this.volte("p" + ip) > 10) return no(429, "aspetta");
      if (!testo(d.pub, 90) || !/^[\w-]{87}$/.test(d.pub)) return no(400, "dati");
      if (u && u.hash !== h) return no(409, "preso");
      await s.put("u", { hash: h, pub: d.pub } satisfies Utente);
      await vivo();
      return json({ ok: true });
    }
    if (!u) return no(404, "nessuno");
    if (azione === "cerca")
      return this.volte("s" + ip) > 20 ? no(429, "aspetta") : json({ pub: u.pub });
    if (azione === "richiesta") {
      if (this.volte("r" + ip) > 5) return no(429, "aspetta");
      if (!testo(d.eph, 90) || !/^[\w-]{87}$/.test(d.eph) || !testo(d.dato, 60_000))
        return no(400, "dati");
      if ((await s.list({ prefix: "q:" })).size >= MAX_RICHIESTE) return no(409, "pieno");
      const n = ((await s.get<number>("qn")) ?? 0) + 1;
      await s.put("qn", n);
      await s.put("q:" + numero(n), { n, eph: d.eph, dato: d.dato, t: Date.now() });
      if (this.volte("avviso") <= 3) await this.avvisa("a", "richiesta", "");
      return json({ ok: true });
    }
    if (h !== u.hash) return no(403, "no");
    if (azione === "richieste") {
      await vivo();
      return json({ lista: [...(await s.list({ prefix: "q:" })).values()] });
    }
    if (azione === "togli") {
      if (!Number.isInteger(d.n)) return no(400, "dati");
      await s.delete("q:" + numero(d.n as number));
      return json({ ok: true });
    }
    if (azione === "telefono") {
      if (d.endpoint !== null && !servizioValido(d.endpoint)) return no(400, "dati");
      if (d.endpoint === null) await s.delete("t:a");
      else await s.put("t:a", "p:" + (await sha(d.endpoint as string)));
      return json({ ok: true });
    }
    if (azione === "lascia") {
      await s.deleteAlarm();
      await s.deleteAll();
      return json({ ok: true });
    }
    return no(404, "niente");
  }

  /** Manda un avviso al telefono dell'amico, se ha le notifiche attive. */
  private async avvisa(lato: Lato, tipo: Motivo["tipo"], id: string) {
    const tel = await this.ctx.storage.get<string>("t:" + lato);
    if (!tel) return false;
    try {
      const p = this.env.ROOMS.get(this.env.ROOMS.idFromName(tel));
      const r = await p.fetch("https://do/telefono/avvisa", {
        method: "POST",
        body: JSON.stringify({ tipo, id }),
      });
      return r.ok && ((await r.json()) as { ok: boolean }).ok;
    } catch {
      return false;
    }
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
    if (await s.get("u")) return s.deleteAll(); // nome utente abbandonato
    if (!(await s.get("b"))) return s.deleteAll(); // invito mai accettato
    await this.svuota("a"); // recap vecchi
    await this.svuota("b");
  }

  private async amici(req: Request, [azione, x, y]: string[]) {
    const s = this.ctx.storage;
    const a = await s.get<Persona>("a");
    const b = await s.get<Persona>("b");

    if (azione === "crea" || azione === "accetta") {
      const d = (await req.json().catch(() => null)) as {
        token?: unknown;
        nome?: unknown;
        profilo?: unknown;
      } | null;
      if (!d || !testo(d.token, 64) || d.token.length < 20 || !testo(d.nome, 400))
        return no(400, "dati");
      const p = { hash: await sha(d.token), nome: d.nome };
      if (azione === "crea") {
        if (a) return no(409, "esiste");
        await s.put("a", p);
        // Il profilo, cifrato, serve a mostrare la foto a chi apre l'invito.
        if (testo(d.profilo, 60_000)) {
          await s.put("pr:a", d.profilo);
          await s.put("pv:a", Date.now());
        }
        await s.setAlarm(Date.now() + 30 * GIORNO);
        return json({ ok: true });
      }
      if (!a) return no(404, "scaduto");
      if (p.hash === a.hash) return no(409, "tuo");
      if (b && b.hash !== p.hash) return no(409, "usato");
      if (!b) {
        await s.put("b", p);
        await s.deleteAlarm();
        await this.segna({ a: 1 });
      }
      return json({ ok: true, altro: a.nome });
    }

    if (!a) return no(404, "scaduto");
    if (azione === "invito") 
      return b
        ? no(409, "usato")
        : json({ nome: a.nome, profilo: (await s.get<string>("pr:a")) ?? null });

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
        profilo: (await s.get<number>("pv:" + altro)) ?? 0,
        chat: (await s.get<number>("u:" + altro)) ?? 0,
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

    const id = req.headers.get("x-id") ?? "";
    if (azione === "telefono") {
      const d = (await req.json().catch(() => null)) as { endpoint?: unknown } | null;
      if (!d || (d.endpoint !== null && !servizioValido(d.endpoint))) return no(400, "dati");
      if (d.endpoint === null) await s.delete("t:" + io);
      else await s.put("t:" + io, "p:" + (await sha(d.endpoint as string)));
      return json({ ok: true });
    }
    if (azione === "spinta") {
      const ultima = (await s.get<number>("sp:" + io)) ?? 0;
      if (Date.now() - ultima < 3 * 3_600_000) return no(429, "aspetta");
      await s.put("sp:" + io, Date.now());
      const arrivata = await this.avvisa(altro, "promemoria", id);
      if (!arrivata) await s.delete("sp:" + io);
      return json({ arrivata });
    }
    if (azione === "profilo") {
      // Nome, frase e foto piccola, cifrati: li apre solo l'amico.
      if (req.method === "GET")
        return json({ dato: (await s.get<string>("pr:" + altro)) ?? null });
      const d = (await req.json().catch(() => null)) as { dato?: unknown } | null;
      if (!d || !testo(d.dato, 60_000)) return no(400, "dati");
      await s.put("pr:" + io, d.dato);
      await s.put("pv:" + io, Date.now());
      return json({ ok: true });
    }
    if (azione === "chat") {
      if (req.method === "GET") {
        const dopo = Number(x || 0);
        if (!Number.isInteger(dopo) || dopo < 0) return no(400, "dati");
        const l = await s.list<Messaggio>({ prefix: "m:", start: "m:" + numero(dopo + 1) });
        return json({ lista: [...l.values()] });
      }
      const d = (await req.json().catch(() => null)) as { dato?: unknown } | null;
      if (!d || !testo(d.dato, 6000)) return no(400, "dati");
      const m = Math.floor(Date.now() / 60_000);
      if (m !== this.minuto) {
        this.minuto = m;
        this.recenti.clear();
      }
      const quanti = (this.recenti.get(io) ?? 0) + 1;
      this.recenti.set(io, quanti);
      if (quanti > 30) return no(429, "aspetta");
      const n = ((await s.get<number>("cn")) ?? 0) + 1;
      await s.put("cn", n);
      await s.put("m:" + numero(n), { n, da: io, t: Date.now(), c: d.dato });
      await s.put("u:" + io, n);
      if (n > MAX_MESSAGGI) await s.delete("m:" + numero(n - MAX_MESSAGGI));
      // Un avviso ogni 20 secondi basta: il telefono poi li mostra tutti insieme.
      const ultimo = (await s.get<number>("av:" + io)) ?? 0;
      if (Date.now() - ultimo > 20_000) {
        await s.put("av:" + io, Date.now());
        await this.avvisa(altro, "messaggio", id);
      }
      return json({ n });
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
/** Il sito puo' stare anche su GitHub e usare questo server. Il pannello admin no: resta solo qui. */
const FUORI = /^https:\/\/(alb816978|faceday)\.github\.io$/;
export async function api(req: Request, env: Env): Promise<Response | null> {
  const da = req.headers.get("origin") ?? "";
  const u = new URL(req.url);
  if (!FUORI.test(da) || !/^\/api\/(notifiche|amici|utenti|conta|codice)(\/|$)/.test(u.pathname))
    return rispondi(req, env);
  const permessi = {
    "access-control-allow-origin": da,
    "access-control-allow-methods": "GET, POST, PUT",
    "access-control-allow-headers": "authorization, content-type",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: permessi });
  const r = await rispondi(req, env);
  if (!r) return r;
  const h = new Headers(r.headers);
  for (const [k, v] of Object.entries(permessi)) h.set(k, v);
  return new Response(r.body, { status: r.status, headers: h });
}

async function rispondi(req: Request, env: Env): Promise<Response | null> {
  const u = new URL(req.url);
  const m = /^\/api\/(notifiche|amici|utenti|conta|codice|admin)(?:\/(.*))?$/.exec(u.pathname);
  if (!m) return null;
  if (!env.ROOMS) return no(503, "non pronto");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTE + 1000) return no(413, "grande");
  const chiama = (nome: string, percorso: string, init?: RequestInit) =>
    env.ROOMS.get(env.ROOMS.idFromName(nome)).fetch(
      "https://do/" + percorso,
      init as never,
    ) as unknown as Promise<Response>;

  if (m[1] === "conta") {
    if (req.method !== "POST" || m[2]) return no(404, "niente");
    const da = req.headers.get("origin");
    if (da && da !== u.origin && !FUORI.test(da)) return no(403, "no");
    const d = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const buoni: Numeri = {};
    for (const k of DAL_TELEFONO) {
      const v = d?.[k];
      if (Number.isInteger(v) && (v as number) > 0) buoni[k] = Math.min(20, v as number);
    }
    if (!Object.keys(buoni).length) return no(400, "dati");
    return chiama("conta", "conta", {
      method: "POST",
      headers: { "x-ip": req.headers.get("cf-connecting-ip") ?? "?" },
      body: JSON.stringify(buoni),
    });
  }

  if (m[1] === "codice") {
    if (req.method !== "POST" || m[2]) return no(404, "niente");
    const da = req.headers.get("origin");
    if (da && da !== u.origin && !FUORI.test(da)) return no(403, "no");
    const d = (await req.json().catch(() => null)) as { codice?: unknown; chi?: unknown } | null;
    if (!d || typeof d.codice !== "string" || !CODICE.test(d.codice)) return no(400, "formato");
    if (!testo(d.chi, 64) || d.chi.length < 20) return no(400, "dati");
    return chiama("conta", "codice", {
      method: "POST",
      headers: { "x-ip": req.headers.get("cf-connecting-ip") ?? "?" },
      body: JSON.stringify({ codice: d.codice, chi: d.chi }),
    });
  }

  if (m[1] === "admin") {
    const cosa = m[2] ?? "";
    const ok = /^(numeri|codici)$/.test(cosa) ? "GET" : /^(attiva|entra|esci|crea|togli)$/.test(cosa) ? "POST" : "";
    if (req.method !== ok) return no(404, "niente");
    const da = req.headers.get("origin");
    if (ok === "POST" && da !== u.origin) return no(403, "no");
    return chiama("conta", "admin/" + cosa, {
      method: ok,
      headers: { cookie: req.headers.get("cookie") ?? "" },
      body: ok === "POST" ? await req.arrayBuffer() : undefined,
    });
  }

  if (m[1] === "utenti") {
    const [nome, azione = "", altro] = (m[2] ?? "").split("/");
    const ok = /^(cerca|richieste)$/.test(azione)
      ? "GET"
      : /^(prendi|richiesta|togli|telefono|lascia)$/.test(azione)
        ? "POST"
        : "";
    if (req.method !== ok || altro !== undefined) return no(404, "niente");
    if (!UTENTE.test(nome)) return no(400, "nome");
    if (azione === "prendi" && RISERVATI.test(nome)) return no(409, "preso");
    const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
    if (!/^(cerca|richiesta)$/.test(azione) && token.length < 20) return no(403, "no");
    return chiama("n:" + nome, "utenti/" + azione, {
      method: ok,
      headers: {
        authorization: req.headers.get("authorization") ?? "",
        "x-ip": req.headers.get("cf-connecting-ip") ?? "?",
      },
      body: ok === "POST" ? await req.arrayBuffer() : undefined,
    });
  }

  if (m[1] === "notifiche") {
    if (m[2] === "chiave" && req.method === "GET") {
      const { pub } = (await (await chiama("vapid", "vapid")).json()) as { pub: string };
      return json({ chiave: pub });
    }
    const cosa = m[2] ?? "";
    if (req.method !== "POST" || !["metti", "togli", "prova", "motivo"].includes(cosa)) return no(404, "niente");
    const d = (await req.json().catch(() => null)) as {
      endpoint?: unknown;
      tz?: unknown;
      ora?: unknown;
    } | null;
    if (!d || !servizioValido(d.endpoint)) return no(400, "indirizzo");
    let tz = testo(d.tz, 60) ? d.tz : "Europe/Rome";
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
    } catch {
      tz = "Europe/Rome";
    }
    const ora = testo(d.ora, 5) && /^([01]\d|2[0-3]):[0-5]\d$/.test(d.ora) ? d.ora : "15:30";
    return chiama("p:" + (await sha(d.endpoint)), "telefono/" + cosa, {
      method: "POST",
      body: JSON.stringify({ endpoint: d.endpoint, tz, ora }),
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
    telefono: "POST",
    spinta: "POST",
    invito: "GET",
    stato: "GET",
  };
  const ok =
    azione === "foto"
      ? /^(GET|PUT)$/.test(req.method)
      : azione === "chat" || azione === "profilo"
        ? /^(GET|POST)$/.test(req.method)
        : metodo[azione] === req.method;
  if (!/^[\w-]{22}$/.test(id) || !ok) return no(404, "niente");
  return chiama("a:" + id, ["amici", azione, x, y].map(encodeURIComponent).join("/"), {
    method: req.method,
    headers: { authorization: req.headers.get("authorization") ?? "", "x-id": id },
    body: req.method === "GET" ? undefined : await req.arrayBuffer(),
  });
}
