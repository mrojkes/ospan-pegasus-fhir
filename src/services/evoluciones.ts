import { fetchEvolucionesPaciente } from "../adapters/pegasus/pegasusClient";
import { mapEvolucionToComposition } from "../fhir/mappers/composition";
import {
  listEvolucionesActualesPorIdPaciente,
  tieneEvolucionesLocalesIdPaciente,
  upsertEvolucionVersionSiCambio,
  EvolucionActualRow,
} from "../persistence/evolucionRepo";

export interface EvolucionesResultado {
  evoluciones: EvolucionActualRow[];
  fuente: "local" | "vivo" | "sin-id-paciente";
  nuevasVersiones: number;
}

/**
 * Evoluciones (historia clinica en texto libre) de un paciente
 * (2026-12-17). Mismo patron que `obtenerTurnosPaciente` -- ver ahi la
 * nota sobre por que hace falta `idPaciente` resuelto de antemano.
 */
export async function obtenerEvolucionesPaciente(params: {
  idPaciente?: number | string | null;
  tipo?: string;
  fresh?: boolean;
}): Promise<EvolucionesResultado> {
  const { idPaciente, tipo, fresh } = params;

  if (!idPaciente) {
    return { evoluciones: [], fuente: "sin-id-paciente", nuevasVersiones: 0 };
  }

  if (!fresh) {
    const hayLocal = await tieneEvolucionesLocalesIdPaciente(idPaciente);
    if (hayLocal) {
      const todas = await listEvolucionesActualesPorIdPaciente(idPaciente);
      return {
        evoluciones: tipo ? todas.filter((e) => e.tipo_nombre === tipo) : todas,
        fuente: "local",
        nuevasVersiones: 0,
      };
    }
  }

  const respuesta = await fetchEvolucionesPaciente({ idPaciente, tipo });
  let nuevasVersiones = 0;
  for (const evolucion of respuesta.evoluciones) {
    const composition = mapEvolucionToComposition(evolucion);
    const r = await upsertEvolucionVersionSiCambio(evolucion, composition);
    if (r.inserted) nuevasVersiones++;
  }

  const todas = await listEvolucionesActualesPorIdPaciente(idPaciente);
  return {
    evoluciones: tipo ? todas.filter((e) => e.tipo_nombre === tipo) : todas,
    fuente: "vivo",
    nuevasVersiones,
  };
}
