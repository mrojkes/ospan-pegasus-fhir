import { getPool } from "./db";
import type { PegasusEvolucion } from "../adapters/pegasus/pegasusTypes";
import type { Composition } from "../fhir/types/r4";
import { mapEvolucionToComposition } from "../fhir/mappers/composition";
import { stringifyCanonico } from "./canonico";

const SOURCE_SYSTEM = "pegasus-panda";

export interface UpsertEvolucionResult {
  inserted: boolean;
  version: number;
  cambioDeContenido: boolean;
}

/**
 * A diferencia de ordenes/turnos, una evolucion no tiene un `IdEstado`
 * propio -- se versiona por cambio de CONTENIDO (compara el `raw_pegasus`
 * completo, canonico, contra la ultima version guardada). Esto cubre el
 * caso de que Pegasus permita corregir una evolucion ya cargada; si nunca
 * cambia nada despues de creada, en la practica esto nunca inserta una
 * segunda version. Sigue siendo append-only, igual que el resto.
 */
export async function upsertEvolucionVersionSiCambio(
  evolucion: PegasusEvolucion,
  composition: Composition
): Promise<UpsertEvolucionResult> {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const { rows: last } = await client.query(
      `select version, raw_pegasus
       from fhir_repo.evolucion_snapshot
       where source_system = $1 and id_evolucion = $2
       order by version desc
       limit 1
       for update`,
      [SOURCE_SYSTEM, evolucion.IdEvolucion]
    );

    const ultimaVersion = last[0]?.version ?? 0;
    const cambioDeContenido =
      last.length === 0 ||
      stringifyCanonico(last[0].raw_pegasus) !== stringifyCanonico(evolucion);

    if (last.length > 0 && !cambioDeContenido) {
      await client.query("COMMIT");
      return { inserted: false, version: ultimaVersion, cambioDeContenido: false };
    }

    const nuevaVersion = ultimaVersion + 1;

    await client.query(
      `insert into fhir_repo.evolucion_snapshot (
         source_system, id_evolucion, version, id_hub, id_paciente,
         paciente_nombre, id_tipo, tipo_nombre, id_profesional,
         profesional_nombre, fecha, fhir_resource, raw_pegasus
       ) values (
         $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
       )`,
      [
        SOURCE_SYSTEM,
        evolucion.IdEvolucion,
        nuevaVersion,
        evolucion.IdHub,
        evolucion.IdPaciente,
        evolucion.PacienteNombre ?? null,
        evolucion.IdTipo ?? null,
        evolucion.TipoNombre,
        evolucion.IdProfesional ?? null,
        evolucion.ProfesionalNombre ?? null,
        evolucion.Fecha ?? null,
        JSON.stringify(composition),
        JSON.stringify(evolucion),
      ]
    );

    await client.query("COMMIT");
    return { inserted: true, version: nuevaVersion, cambioDeContenido };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

interface FilaEvolucionParaReprocesar {
  source_system: string;
  id_evolucion: number;
  version: number;
  raw_pegasus: PegasusEvolucion;
  fhir_resource: Composition;
}

/** Igual criterio que reprocesarBundles/reprocesarTurnos: recalcula el
 * Composition derivado a partir del raw_pegasus ya persistido, sin crear
 * version nueva ni tocar el historial. */
export async function reprocesarEvoluciones(): Promise<{
  revisadas: number;
  actualizadas: number;
}> {
  const pool = getPool();
  const { rows } = await pool.query<FilaEvolucionParaReprocesar>(
    `select source_system, id_evolucion, version, raw_pegasus, fhir_resource
     from fhir_repo.evolucion_actual`
  );

  let actualizadas = 0;
  for (const fila of rows) {
    const nuevo = mapEvolucionToComposition(fila.raw_pegasus);
    if (stringifyCanonico(nuevo) === stringifyCanonico(fila.fhir_resource)) {
      continue;
    }
    await pool.query(
      `update fhir_repo.evolucion_snapshot
       set fhir_resource = $1
       where source_system = $2 and id_evolucion = $3 and version = $4`,
      [JSON.stringify(nuevo), fila.source_system, fila.id_evolucion, fila.version]
    );
    actualizadas++;
  }

  return { revisadas: rows.length, actualizadas };
}

export interface EvolucionActualRow {
  id_evolucion: number;
  version: number;
  id_hub: string | null;
  id_paciente: number | null;
  paciente_nombre: string | null;
  tipo_nombre: string;
  profesional_nombre: string | null;
  fecha: string | null;
  fhir_resource: Composition;
  raw_pegasus: PegasusEvolucion;
  synced_at: string;
}

async function listActual(
  where: string,
  params: unknown[]
): Promise<EvolucionActualRow[]> {
  const { rows } = await getPool().query(
    `select id_evolucion, version, id_hub, id_paciente, paciente_nombre,
            tipo_nombre, profesional_nombre, fecha, fhir_resource, raw_pegasus,
            synced_at
     from fhir_repo.evolucion_actual
     where ${where}
     order by fecha desc nulls last`,
    params
  );
  return rows;
}

export const listEvolucionesActualesPorIdHub = (idHub: string) =>
  listActual("id_hub = $1", [idHub]);

export const listEvolucionesActualesPorIdPaciente = (
  idPaciente: number | string
) => listActual("id_paciente = $1", [idPaciente]);

export async function tieneEvolucionesLocalesIdPaciente(
  idPaciente: number | string
): Promise<boolean> {
  const { rows } = await getPool().query(
    `select 1 from fhir_repo.evolucion_actual where id_paciente = $1 limit 1`,
    [idPaciente]
  );
  return rows.length > 0;
}
