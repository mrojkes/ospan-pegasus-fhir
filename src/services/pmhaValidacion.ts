import {
  consultarSocioPorDocumento,
  PmhaApiError,
} from "../adapters/pmha/pmhaClient";
import type { PmhaDatosSocioResponse } from "../adapters/pmha/pmhaTypes";

/**
 * Validación de asociado contra el Plan Médico Hospital Alemán.
 *
 * El WS devuelve el estado como TEXTO ("El socio esta activo.", etc.).
 * Acá se traduce a un código estable para que el resto de OSPAN no
 * dependa de cómo el PMHA redacte el mensaje. Solo "activo" habilita.
 */

export type EstadoPmha =
  | "activo"
  | "inactivo"
  | "familiar_inactivo"
  | "inhibido"
  | "activacion_futura"
  | "licencia"
  | "no_encontrado"
  | "desconocido";

export const ETIQUETA_ESTADO: Record<EstadoPmha, string> = {
  activo: "Activo",
  inactivo: "Inactivo",
  familiar_inactivo: "Familiar inactivo",
  inhibido: "Inhibido",
  activacion_futura: "Se activa a futuro",
  licencia: "De licencia",
  no_encontrado: "No encontrado",
  desconocido: "Estado no reconocido",
};

export interface ValidacionAsociadoPmha {
  documento: number;
  encontrado: boolean;
  /** true SOLO si el estado es "activo". */
  habilitado: boolean;
  estado: EstadoPmha;
  estadoTexto: string | null; // texto original del PMHA
  /** Para activacion_futura: fecha ISO (AAAA-MM-DD) en que se activa. */
  fechaActivacion: string | null;
  socio: {
    apellidos: string;
    nombres: string;
    email: string | null;
    nroSocio: number | null;
    nroFamiliar: number | null;
    deuda: number | null;
    prioridad: number | null;
  } | null;
  mensajeValidacion: string;
  consultadoEn: string;
  duracionMs: number;
  tokenRenovado: boolean;
  /** Respuesta cruda del WS, sin tocar. */
  raw: PmhaDatosSocioResponse;
}

/** Quita tildes, pasa a minúsculas y colapsa espacios. */
function normalizarTexto(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function clasificarEstado(texto: string | undefined | null): {
  estado: EstadoPmha;
  fechaActivacion: string | null;
} {
  if (!texto) return { estado: "desconocido", fechaActivacion: null };
  const t = normalizarTexto(texto);

  // "El socio se activará el DD/MM/YYYY"
  const fut = t.match(/se activara el (\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (fut) {
    const [, d, m, a] = fut;
    return {
      estado: "activacion_futura",
      fechaActivacion: `${a}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`,
    };
  }
  if (t.includes("familiar") && t.includes("inactivo"))
    return { estado: "familiar_inactivo", fechaActivacion: null };
  if (t.includes("inactivo")) return { estado: "inactivo", fechaActivacion: null };
  if (t.includes("inhibido")) return { estado: "inhibido", fechaActivacion: null };
  if (t.includes("licencia")) return { estado: "licencia", fechaActivacion: null };
  if (t.includes("activo")) return { estado: "activo", fechaActivacion: null };
  return { estado: "desconocido", fechaActivacion: null };
}

/**
 * El ejemplo de la doc trae el mail como "[x@y.com](mailto:x@y.com)"
 * (probablemente un artefacto del copiado). Si llega así, se extrae la
 * dirección; si llega limpio, queda igual.
 */
export function limpiarEmail(valor: string | undefined | null): string | null {
  if (!valor) return null;
  const v = valor.trim();
  const md = v.match(/^\[([^\]]+)\]\(mailto:[^)]*\)$/i);
  const mail = (md ? md[1] : v).replace(/^mailto:/i, "").trim();
  return mail || null;
}

/**
 * Acepta "12.345.678", "12 345 678", "12345678". Devuelve el número o un
 * mensaje de error.
 */
export function parsearDocumento(
  entrada: unknown
): { ok: true; documento: number } | { ok: false; error: string } {
  const limpio = String(entrada ?? "").replace(/[.\s-]/g, "");
  if (!limpio) return { ok: false, error: "Ingresá un número de documento." };
  if (!/^\d+$/.test(limpio))
    return { ok: false, error: "El documento solo puede tener números." };
  if (limpio.length < 6 || limpio.length > 9)
    return { ok: false, error: "El documento tiene que tener entre 6 y 9 dígitos." };
  return { ok: true, documento: Number(limpio) };
}

export async function validarAsociadoPmha(
  documento: number
): Promise<ValidacionAsociadoPmha> {
  const { data, tokenRenovado, duracionMs } =
    await consultarSocioPorDocumento(documento);

  if (data.success !== 1) {
    throw new PmhaApiError(
      `El WS del PMHA indicó un error: ${data.mensajeValidacion ?? "sin mensaje"}`,
      200,
      "consulta",
      data
    );
  }

  const encontrado = data.validacion === 1;
  const { estado, fechaActivacion } = encontrado
    ? clasificarEstado(data.estado)
    : { estado: "no_encontrado" as EstadoPmha, fechaActivacion: null };

  return {
    documento,
    encontrado,
    habilitado: estado === "activo",
    estado,
    estadoTexto: data.estado ?? null,
    fechaActivacion,
    socio: encontrado
      ? {
          apellidos: (data.apellidos ?? "").trim(),
          nombres: (data.nombres ?? "").trim(),
          email: limpiarEmail(data.email),
          nroSocio: data.nrosoc ?? null,
          nroFamiliar: data.nrofam ?? null,
          deuda: data.deuda ?? null,
          prioridad: data.prioridad ?? null,
        }
      : null,
    mensajeValidacion: data.mensajeValidacion ?? "",
    consultadoEn: new Date().toISOString(),
    duracionMs,
    tokenRenovado,
    raw: data,
  };
}
