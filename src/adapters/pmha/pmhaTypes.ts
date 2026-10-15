/**
 * Tipos del WS del Plan Médico Hospital Alemán (PMHA) — consulta de socio
 * por número de documento. Tal cual los documentó la gente del PMHA.
 */

/** Respuesta de POST /oauth/token?grant_type=client_credentials */
export interface PmhaTokenResponse {
  access_token: string;
  token_type: string; // "bearer"
  expires_in: number; // documentado como 3600000 (unidad no aclarada)
}

/** Body de POST /ospan/datosSociosNrodoc */
export interface PmhaDatosSocioRequest {
  ingNrodoc: number;
}

/**
 * Respuesta de /ospan/datosSociosNrodoc.
 * Cuando el socio no existe solo vienen success/validacion/mensajeValidacion.
 */
export interface PmhaDatosSocioResponse {
  success: number; // 1 = la llamada se procesó
  validacion: number; // 1 = se encontró socio, 0 = no
  mensajeValidacion: string; // "OK" | "No se encontro socio para el numero de documento"
  apellidos?: string;
  nombres?: string;
  email?: string;
  estado?: string; // texto libre, ver ESTADOS en pmhaValidacion.ts
  deuda?: number;
  nrofam?: number;
  nrosoc?: number;
  prioridad?: number;
}
