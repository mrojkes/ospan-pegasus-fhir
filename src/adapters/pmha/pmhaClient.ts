import type {
  PmhaDatosSocioResponse,
  PmhaTokenResponse,
} from "./pmhaTypes";

/**
 * Cliente del WS del Plan Médico Hospital Alemán.
 *
 * Circuito (según la documentación del PMHA):
 *   1. POST {base}/oauth/token?grant_type=client_credentials
 *      con "Authorization: Basic {PMHA_BASIC_TOKEN}"  ->  access_token
 *   2. POST {base}/ospan/datosSociosNrodoc
 *      con "Authorization: Bearer {access_token}" y body {"ingNrodoc": n}
 *   3. Si el WS responde 401, el bearer venció: se pide uno nuevo y se
 *      reintenta UNA vez.
 *
 * El bearer se cachea en memoria del proceso. El PMHA documenta
 * expires_in = 3600000 sin aclarar la unidad (¿ms = 1 h? ¿s = 41 días?),
 * así que no se confía en ese número: se renueva como mucho cada
 * PMHA_TOKEN_MAX_MIN minutos (default 50) y, de todos modos, ante
 * cualquier 401.
 *
 * Configuración (Secrets de Replit, NUNCA en el repo, que es público):
 *   PMHA_BASIC_TOKEN   token Basic que entregó el PMHA (obligatorio)
 *   PMHA_BASE_URL      default https://ws.hospitalaleman.com/ords/ha
 *   PMHA_TIMEOUT_MS    default 15000
 *   PMHA_TOKEN_MAX_MIN default 50
 */

export class PmhaApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly etapa: "token" | "consulta" | "config" | "red",
    public readonly body?: unknown
  ) {
    super(message);
    this.name = "PmhaApiError";
  }
}

function cfg() {
  return {
    baseUrl: (
      process.env.PMHA_BASE_URL ?? "https://ws.hospitalaleman.com/ords/ha"
    ).replace(/\/+$/, ""),
    basicToken: (process.env.PMHA_BASIC_TOKEN ?? "").trim(),
    timeoutMs: Number(process.env.PMHA_TIMEOUT_MS ?? 15000),
    tokenMaxMin: Number(process.env.PMHA_TOKEN_MAX_MIN ?? 50),
  };
}

export function pmhaConfigurado(): boolean {
  return cfg().basicToken.length > 0;
}

export function pmhaBaseUrl(): string {
  return cfg().baseUrl;
}

// --- cache del bearer --------------------------------------------------

let cache: { token: string; venceEn: number } | null = null;
/** Si hay un pedido de token en curso, los demás lo esperan (evita N pedidos simultáneos). */
let pedidoEnCurso: Promise<string> | null = null;

export function invalidarTokenPmha(): void {
  cache = null;
}

async function leerBody(res: Response): Promise<unknown> {
  const texto = await res.text().catch(() => "");
  try {
    return JSON.parse(texto);
  } catch {
    return texto;
  }
}

async function fetchConTimeout(
  url: string,
  init: RequestInit,
  etapa: "token" | "consulta"
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(cfg().timeoutMs),
    });
  } catch (e) {
    const motivo =
      (e as Error)?.name === "TimeoutError"
        ? `sin respuesta en ${cfg().timeoutMs} ms`
        : (e as Error)?.message ?? String(e);
    throw new PmhaApiError(
      `No se pudo contactar al WS del PMHA (${etapa}): ${motivo}`,
      0,
      "red"
    );
  }
}

async function pedirTokenNuevo(): Promise<string> {
  const { baseUrl, basicToken, tokenMaxMin } = cfg();
  if (!basicToken) {
    throw new PmhaApiError(
      "Falta el Secret PMHA_BASIC_TOKEN (token Basic del Plan Médico Hospital Alemán).",
      0,
      "config"
    );
  }

  const res = await fetchConTimeout(
    `${baseUrl}/oauth/token?grant_type=client_credentials`,
    {
      method: "POST",
      headers: { Authorization: `Basic ${basicToken}`, Accept: "application/json" },
    },
    "token"
  );

  const body = await leerBody(res);
  if (!res.ok) {
    throw new PmhaApiError(
      `El PMHA rechazó el pedido de token (HTTP ${res.status}). Revisar PMHA_BASIC_TOKEN.`,
      res.status,
      "token",
      body
    );
  }

  const data = body as Partial<PmhaTokenResponse>;
  if (!data || typeof data.access_token !== "string" || !data.access_token) {
    throw new PmhaApiError(
      "La respuesta de token del PMHA no trae access_token.",
      res.status,
      "token",
      body
    );
  }

  cache = {
    token: data.access_token,
    venceEn: Date.now() + tokenMaxMin * 60_000,
  };
  return data.access_token;
}

async function obtenerToken(forzarNuevo = false): Promise<string> {
  if (!forzarNuevo && cache && cache.venceEn > Date.now()) return cache.token;
  if (!pedidoEnCurso) {
    pedidoEnCurso = pedirTokenNuevo().finally(() => {
      pedidoEnCurso = null;
    });
  }
  return pedidoEnCurso;
}

// --- consulta ----------------------------------------------------------

export interface PmhaConsultaResultado {
  data: PmhaDatosSocioResponse;
  /** true si hubo que renovar el bearer por un 401 en el medio. */
  tokenRenovado: boolean;
  duracionMs: number;
}

async function llamarDatosSocio(
  token: string,
  nroDoc: number
): Promise<Response> {
  return fetchConTimeout(
    `${cfg().baseUrl}/ospan/datosSociosNrodoc`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ ingNrodoc: nroDoc }),
    },
    "consulta"
  );
}

export async function consultarSocioPorDocumento(
  nroDoc: number
): Promise<PmhaConsultaResultado> {
  const t0 = Date.now();
  let tokenRenovado = false;

  let res = await llamarDatosSocio(await obtenerToken(), nroDoc);

  if (res.status === 401) {
    // Bearer vencido (paso 5 de la doc del PMHA): pedir otro y reintentar una vez.
    invalidarTokenPmha();
    tokenRenovado = true;
    res = await llamarDatosSocio(await obtenerToken(true), nroDoc);
  }

  const body = await leerBody(res);
  if (!res.ok) {
    throw new PmhaApiError(
      res.status === 401
        ? "El WS del PMHA sigue respondiendo 401 con un token recién emitido."
        : `El WS del PMHA respondió HTTP ${res.status}.`,
      res.status,
      "consulta",
      body
    );
  }
  if (!body || typeof body !== "object") {
    throw new PmhaApiError(
      "El WS del PMHA devolvió una respuesta que no es JSON.",
      res.status,
      "consulta",
      body
    );
  }

  return {
    data: body as PmhaDatosSocioResponse,
    tokenRenovado,
    duracionMs: Date.now() - t0,
  };
}
