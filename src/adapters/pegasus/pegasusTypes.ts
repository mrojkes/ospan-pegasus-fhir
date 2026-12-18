/**
 * Tipos del JSON que devuelve la API de Pegasus (Panda HIS) para ordenes medicas.
 * Fuente: documentacion "API Ordenes medicas" (GET /api/ordenesmedicas,
 * GET /api/ordenesmedicas/{id}).
 *
 * Notas del dominio (importantes para no romper supuestos al mapear a FHIR):
 * - La mascota SIEMPRE se identifica por id_hub (IdHub). NroAfiliado viaja
 *   pero es el documento del tutor, no identifica a la mascota.
 * - Solo se devuelven ordenes cuya cobertura es OSPAN (IdCobertura = 1).
 * - Si una orden esta fuera de ese alcance, el detalle da 404 (indistinguible
 *   de "no existe").
 * - Los items NO tienen estado de autorizacion propio; lo real es `Realizada`.
 * - Importe/ImporteTotal hoy siempre devuelven 0 (precios de lista en 0 y
 *   OSPAN sin convenio cargado en Panda). No tratar como valor real todavia.
 */

export type PegasusEstadoCodigo = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const PEGASUS_ESTADOS: Record<PegasusEstadoCodigo, string> = {
  1: "Pendiente de realizacion",
  2: "Cancelada por tutor",
  3: "Realizada",
  4: "Cancelada por medico",
  5: "Realizada, informe pendiente",
  6: "Autorizado por el tutor",
  7: "Duplicado",
};

/**
 * Adjunto de una orden, version "detalle" (agregado 2026-12-17, ya en
 * produccion). Convive con el array viejo `Adjuntos` (string[], URLs
 * directas al repositorio, SIN token) -- ese no cambia en nada. Lo nuevo
 * es `UrlConToken`: baja el archivo autenticado con el mismo Bearer token
 * de la API, en vez del link directo al repositorio (que se abre sin
 * ninguna credencial). Se prioriza `UrlConToken` en los mappers/back
 * office; el array viejo queda como fallback si por lo que sea un
 * adjunto no trae detalle.
 */
export interface PegasusAdjuntoDetalle {
  IdAdjunto?: number;
  Nombre?: string | null;
  Url?: string | null; // equivalente al link directo (sin token) de `Adjuntos`
  UrlConToken: string; // descarga autenticada -- preferir siempre esta
}

export interface PegasusOrdenMedicaItem {
  IdOrdenMedicaItem: number;
  IdOrdenMedica?: number;
  IdSku: number;
  Descripcion: string;
  Indicaciones?: string | null;
  Realizada: boolean;
  Notas?: string | null;
  NumValor?: number | null;
  TextValor?: string | null;
  Valor?: string | null;
  Unidad?: string | null;
  ValoresReferencia?: string | null;
  IdProfesionalRealiza?: number | null;
  ProfesionalRealiza?: string | null;
  MatriculaRealiza?: string | null;
  Importe: number;
}

export interface PegasusOrdenMedica {
  IdOrdenMedica: number;
  Fecha: string; // ISO local, sin timezone explicito
  IdEstado: PegasusEstadoCodigo;
  EstadoNombre: string;
  IdSucursal?: number;
  SucursalNombre?: string;
  IdMedico?: number;
  MedicoNombre?: string;
  MedicoMatricula?: string | null;
  IdServicio?: number;
  ServicioNombre?: string;
  IdCobertura?: number; // siempre 1 (OSPAN) en este endpoint
  CoberturaNombre?: string;
  NroAfiliado?: string | null; // informativo, NO identifica a la mascota
  IdPaciente: number; // id interno Pegasus de la mascota
  IdHub: string; // id de la mascota en el HUB de OSPAN (clave real)
  PacienteNombre?: string;
  PacienteFechaNac?: string | null;
  EspecieNombre?: string; // Canino, Felino, etc.
  RazaNombre?: string;
  IdTutor?: number;
  TutorNombre?: string;
  TutorDocumento?: number | null;
  Diagnostico?: string | null;
  Notas?: string | null;
  EvoOrdenMedica?: string | null; // lo solicitado, HTML
  EvoOrdenMedicaResultados?: string | null; // resultados, HTML (informe real de lab)
  Informe?: string | null; // informe, HTML
  FechaResultados?: string | null;
  Recetario_Url?: string | null;
  CantidadItems: number;
  ImporteTotal: number;
  Items: PegasusOrdenMedicaItem[];
  Adjuntos: string[];
  /** Detalle de los mismos adjuntos (2026-12-17): identificados, con
   * nombre y con `UrlConToken` (descarga autenticada). Opcional porque
   * las ordenes ya sincronizadas antes de este cambio, o traidas desde un
   * HIS que todavia no lo soporte, pueden no traerlo. */
  AdjuntosDetalle?: PegasusAdjuntoDetalle[];
}

export interface PegasusOrdenesMedicasListResponse {
  id_hub: string;
  cantidad: number;
  ordenes: PegasusOrdenMedica[];
}

export interface PegasusOrdenesMedicasQuery {
  id_hub: string; // obligatorio
  desde?: string; // AAAA-MM-DD
  hasta?: string; // AAAA-MM-DD
  estado?: PegasusEstadoCodigo;
  top?: number; // default 500, tope 2000
}

/**
 * GET /api/ordenesmedicas/porfecha
 * A diferencia del listado por id_hub, este NO filtra por cobertura: trae
 * ordenes de OSPAN y de cualquier otra. Ventana maxima de 31 dias.
 */
export interface PegasusOrdenesPorFechaQuery {
  desde: string; // AAAA-MM-DD, obligatorio
  hasta?: string; // AAAA-MM-DD, si falta es solo el dia de `desde`. Maximo 31 dias de rango.
  cobertura?: number; // codigo de cobertura, para acotar a una sola
  top?: number; // sin limite si no se manda (trae todo el rango)
}

export interface PegasusOrdenesPorFechaResponse {
  desde: string;
  hasta: string;
  cantidad: number;
  truncado: boolean;
  ordenes: PegasusOrdenMedica[];
}

/**
 * GET /api/ordenesmedicas/pacientes
 * Busca mascotas por el documento del tutor. OJO: el documento NO
 * identifica a un solo tutor (hay documentos repetidos entre varios
 * tutores) -- la respuesta puede traer mascotas de mas de una persona,
 * hay que mirar IdTutor/TutorNombre de cada una, nunca asumir la primera.
 */
export interface PegasusPacientesPorDocumentoQuery {
  documento_tutor: string; // obligatorio
  top?: number; // default 200, tope 2000
}

export interface PegasusPacienteResumen {
  IdPaciente: number;
  IdHub: string | null; // puede faltar si la mascota no es de OSPAN
  PacienteNombre: string;
  PacienteFechaNac?: string | null;
  EspecieNombre?: string;
  RazaNombre?: string;
  IdCobertura?: number;
  CoberturaNombre?: string;
  EsOspan: 0 | 1; // si es 0, esta mascota NO sale por /api/ordenesmedicas (id_hub) -- usar /pacientes/{idPaciente}/ordenes
  IdTutor: number;
  TutorNombre: string;
  TutorDocumento: number;
  CantidadOrdenes: number;
  UltimaOrden?: string | null;
}

export interface PegasusPacientesPorDocumentoResponse {
  documento_tutor: string;
  cantidad: number;
  truncado: boolean;
  pacientes: PegasusPacienteResumen[];
}

/**
 * GET /api/ordenesmedicas/pacientes/{idPaciente}/ordenes
 * Unica via para el historial de una mascota que NO es de OSPAN (la gran
 * mayoria no tiene id_hub). El idPaciente sale de /pacientes.
 *
 * La doc no muestra el shape completo de la respuesta (solo dice "las
 * ordenes vienen con los mismos campos que en el listado"); se modela con
 * el mismo shape que /porfecha (cantidad + ordenes[]) por consistencia --
 * a confirmar/ajustar contra la respuesta real.
 */
export interface PegasusOrdenesPorPacienteQuery {
  idPaciente: number | string;
  desde?: string; // sin esto, toda la historia
  hasta?: string;
  top?: number; // sin esto, toda la historia
}

export interface PegasusOrdenesPorPacienteResponse {
  cantidad: number;
  truncado?: boolean;
  ordenes: PegasusOrdenMedica[];
}

/**
 * GET /api/pacientes/{idPaciente}/turnos
 * GET /api/pacientes/{idPaciente}/evoluciones
 *
 * Dos endpoints nuevos (comunicados por Marcelo 2026-12-17, ya en
 * produccion, mismo token que el resto de la API). OJO: la URL es
 * /api/pacientes/{idPaciente}/... -- un namespace propio, NO
 * /api/ordenesmedicas/pacientes/{idPaciente}/... (ese es el de ordenes,
 * existente). Alcanzan solo a mascotas con IdHub cargado (mascotas de
 * OSPAN) y de esas traen todo lo que tengan -- a diferencia del historial
 * de ordenes por paciente, que existe justamente para mascotas SIN IdHub.
 *
 * La doc no se pudo leer directo (esta en un panel con login propio de
 * Marcelo); el shape de abajo sale de su descripcion en texto, con los
 * mismos nombres de campo que ya usa el resto de la API (PascalCase,
 * IdHub, Id<Entidad>/<Entidad>Nombre) -- A CONFIRMAR contra una respuesta
 * real la primera vez que se use (ver README, "Supuestos a confirmar").
 */
export interface PegasusTurno {
  IdTurno: number;
  FechaHora: string; // ISO local, sin timezone explicito (igual que Fecha en ordenes)
  IdEstado: number; // tabla de estados propia de turnos -- a confirmar con Pegasus
  EstadoNombre: string;
  IdAgenda?: number;
  AgendaNombre?: string;
  IdSede?: number; // Pegasus lo llama "sede" aca; en ordenes medicas el campo equivalente es IdSucursal/SucursalNombre
  SedeNombre?: string;
  IdEspecialidad?: number;
  EspecialidadNombre?: string;
  IdProfesional?: number;
  ProfesionalNombre?: string;
  IdPaciente: number;
  IdHub: string; // siempre presente -- este endpoint solo alcanza mascotas con IdHub
  PacienteNombre?: string;
  IdTutor?: number;
  TutorNombre?: string;
  TutorDocumento?: number | null;
  Notas?: string | null;
}

export interface PegasusTurnosQuery {
  idPaciente: number | string;
  desde?: string; // AAAA-MM-DD
  hasta?: string; // AAAA-MM-DD
  cobertura?: number;
  top?: number;
}

export interface PegasusTurnosResponse {
  cantidad: number;
  truncado?: boolean;
  turnos: PegasusTurno[];
}

/**
 * Evolucion = historia clinica en texto libre. El texto viaja DOS veces:
 * `EvolucionRaw` es el HTML tal como esta guardado en Panda (fuente de
 * verdad -- vale ante cualquier diferencia) y `EvolucionTexto` es el mismo
 * contenido sin etiquetas, ya limpio para mostrar/buscar. No todas son
 * sobre la mascota: hay notas internas del personal (ej. "pase de
 * guardia", "cierre de turno") mezcladas con las clinicas -- se
 * distinguen por `TipoNombre` (el parametro `tipo` de la query pide un
 * solo tipo). Este backend no asume cual es cual (no hay un enum
 * confirmado todavia): se muestran todas con su `TipoNombre` visible.
 */
export interface PegasusEvolucion {
  IdEvolucion: number;
  Fecha: string;
  IdTipo?: number;
  TipoNombre: string;
  EvolucionRaw: string; // HTML original -- fuente de verdad ante cualquier diferencia
  EvolucionTexto: string; // mismo contenido sin HTML, para lectura/busqueda
  IdProfesional?: number;
  ProfesionalNombre?: string;
  IdPaciente: number;
  IdHub: string; // siempre presente -- este endpoint solo alcanza mascotas con IdHub
  PacienteNombre?: string;
}

export interface PegasusEvolucionesQuery {
  idPaciente: number | string;
  desde?: string;
  hasta?: string;
  tipo?: string; // acota a un solo TipoNombre
  top?: number;
}

export interface PegasusEvolucionesResponse {
  cantidad: number;
  truncado?: boolean;
  evoluciones: PegasusEvolucion[];
}
