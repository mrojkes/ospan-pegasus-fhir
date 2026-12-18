import { getPool } from "./db";
import type { PegasusTurno } from "../adapters/pegasus/pegasusTypes";
import type { Appointment } from "../fhir/types/r4";
import { mapTurnoToAppointment } from "../fhir/mappers/appointment";
import { stringifyCanonico } from "./canonico";

const SOURCE_SYSTEM = "pegasus-panda";

export interface UpsertTurnoResult {
  inserted: boolean;
  version: number;
  cambioDeEstado: boolean;
}

/**
 * Igual criterio que `upsertVersionSiCambio` de ordenMedicaRepo.ts: una
 * version nueva (append-only, nunca UPDATE) solo si cambio `IdEstado`
 * desde la ultima version guardada de este turno.
 */
export async function upsertTurnoVersionSiCambio(
  turno: PegasusTurno,
  appointment: Appointment
): Promise<UpsertTurnoResult> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const { rows: last } = await client.query(
      `select version, id_estado
       from fhir_repo.turno_snapshot
       where source_system = $1 and id_turno = $2
       order by version desc
       limit 1
       for update`,
      [SOURCE_SYSTEM, turno.IdTurno]
    );

    const ultimaVersion = last[0]?.version ?? 0;
    const ultimoEstado = last[0]?.id_estado ?? null;
    const cambioDeEstado = ultimoEstado !== turno.IdEstado;

    if (last.length > 0 && !cambioDeEstado) {
      await client.query("COMMIT");
      return { inserted: false, version: ultimaVersion, cambioDeEstado: false };
    }

    const nuevaVersion = ultimaVersion + 1;

    await client.query(
      `insert into fhir_repo.turno_snapshot (
         source_system, id_turno, version, id_hub, id_paciente,
         paciente_nombre, id_tutor, tutor_documento, id_estado, estado_nombre,
         id_agenda, agenda_nombre, id_sede, sede_nombre,
         id_especialidad, especialidad_nombre, id_profesional, profesional_nombre,
         fecha_hora, fhir_resource, raw_pegasus
       ) values (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15,
         $16, $17, $18, $19, $20, $21
       )`,
      [
        SOURCE_SYSTEM,
        turno.IdTurno,
        nuevaVersion,
        turno.IdHub,
        turno.IdPaciente,
        turno.PacienteNombre ?? null,
        turno.IdTutor ?? null,
        turno.TutorDocumento != null ? String(turno.TutorDocumento) : null,
        turno.IdEstado,
        turno.EstadoNombre,
        turno.IdAgenda ?? null,
        turno.AgendaNombre ?? null,
        turno.IdSede ?? null,
        turno.SedeNombre ?? null,
        turno.IdEspecialidad ?? null,
        turno.EspecialidadNombre ?? null,
        turno.IdProfesional ?? null,
        turno.ProfesionalNombre ?? null,
        turno.FechaHora ?? null,
        JSON.stringify(appointment),
        JSON.stringify(turno),
      ]
    );

    await client.query("COMMIT");
    return { inserted: true, version: nuevaVersion, cambioDeEstado };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

interface FilaTurnoParaReprocesar {
  source_system: string;
  id_turno: number;
  version: number;
  raw_pegasus: PegasusTurno;
  fhir_resource: Appointment;
}

/**
 * Igual que `reprocesarBundles` de ordenMedicaRepo.ts, para turnos: el
 * `fhir_resource` (Appointment) es un dato DERIVADO de `raw_pegasus`, asi
 * que corregir un bug en appointment.ts no es un cambio de estado del
 * turno -- se recalcula con UPDATE, sin tocar version/id_estado/historial.
 */
export async function reprocesarTurnos(): Promise<{
  revisadas: number;
  actualizadas: number;
}> {
  const pool = getPool();
  const { rows } = await pool.query<FilaTurnoParaReprocesar>(
    `select source_system, id_turno, version, raw_pegasus, fhir_resource
     from fhir_repo.turno_actual`
  );

  let actualizadas = 0;
  for (const fila of rows) {
    const nuevo = mapTurnoToAppointment(fila.raw_pegasus);
    if (stringifyCanonico(nuevo) === stringifyCanonico(fila.fhir_resource)) {
      continue;
    }
    await pool.query(
      `update fhir_repo.turno_snapshot
       set fhir_resource = $1
       where source_system = $2 and id_turno = $3 and version = $4`,
      [JSON.stringify(nuevo), fila.source_system, fila.id_turno, fila.version]
    );
    actualizadas++;
  }

  return { revisadas: rows.length, actualizadas };
}

export interface TurnoActualRow {
  id_turno: number;
  version: number;
  id_hub: string | null;
  id_paciente: number | null;
  paciente_nombre: string | null;
  id_tutor: number | null;
  tutor_documento: string | null;
  id_estado: number;
  estado_nombre: string;
  agenda_nombre: string | null;
  sede_nombre: string | null;
  especialidad_nombre: string | null;
  profesional_nombre: string | null;
  fecha_hora: string | null;
  fhir_resource: Appointment;
  raw_pegasus: PegasusTurno;
  synced_at: string;
}

async function listActual(
  where: string,
  params: unknown[]
): Promise<TurnoActualRow[]> {
  const { rows } = await getPool().query(
    `select id_turno, version, id_hub, id_paciente, paciente_nombre,
            id_tutor, tutor_documento, id_estado, estado_nombre,
            agenda_nombre, sede_nombre, especialidad_nombre, profesional_nombre,
            fecha_hora, fhir_resource, raw_pegasus, synced_at
     from fhir_repo.turno_actual
     where ${where}
     order by fecha_hora desc nulls last`,
    params
  );
  return rows;
}

export const listTurnosActualesPorIdHub = (idHub: string) =>
  listActual("id_hub = $1", [idHub]);

export const listTurnosActualesPorIdPaciente = (idPaciente: number | string) =>
  listActual("id_paciente = $1", [idPaciente]);

export async function turnoActualPorId(
  idTurno: number | string
): Promise<TurnoActualRow | null> {
  const rows = await listActual("source_system = $1 and id_turno = $2", [
    SOURCE_SYSTEM,
    idTurno,
  ]);
  return rows[0] ?? null;
}

export async function listHistorialPorTurno(idTurno: number | string) {
  const { rows } = await getPool().query(
    `select version, id_estado, estado_nombre, fecha_hora, synced_at
     from fhir_repo.turno_snapshot
     where source_system = $1 and id_turno = $2
     order by version asc`,
    [SOURCE_SYSTEM, idTurno]
  );
  return rows;
}

export async function tieneTurnosLocalesIdPaciente(
  idPaciente: number | string
): Promise<boolean> {
  const { rows } = await getPool().query(
    `select 1 from fhir_repo.turno_actual where id_paciente = $1 limit 1`,
    [idPaciente]
  );
  return rows.length > 0;
}
