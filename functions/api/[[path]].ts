// Su Cloudflare Pages le richieste /api/... passano da qui e usano lo stesso codice del server.
import { api } from "../../server/sagoma.server";

export const onRequest = async ({ request, env }: { request: Request; env: any }) =>
  (await api(request, env)) ??
  new Response('{"errore":"niente"}', {
    status: 404,
    headers: { "content-type": "application/json" },
  });
