import { fetchTurnosPaciente } from "../adapters/pegasus/pegasusClient";
import { mapTurnoToAppointment } from "../fhir/mappers/appointment";
import {
  listTurnosActualesPorIdPaciente,
  tieneTurnosLocalesIdPaciente,
  upsertTurnoVersionSiCambio,
  TurnoActualRow,
} from "../persistence/turnoRepo";

export interface TurnosResultado {
  turnos: TurnoActualRow[];
  fuente: "local" | "vivo" | "sin-id-paciente";
  nuevasVersiones: number;
}

/**
 * Turnos de un paciente (2026-12-17): mismo patron local-first + vivo que
 * `obtenerEstudiosPaciente`. A diferencia de ordenes medicas, el endpoint
 * de Pegasus (GET /api/pacientes/{idPaciente}/turnos) solo acepta
 * `idPaciente` -- no `id_hub` -- asi que hace falta resolverlo ANTES de
 * llamar a este servicio (la ficha de estudios ya lo hace: lo toma del
 * query param si vino, o si no del `id_paciente` de la primera orden
 * medica ya sincronizada -- ver back-office/estudios). Sin `idPaciente`
 * no hay forma de pedir turnos; se devuelve vacio con `fuente:
 * "sin-id-paciente"` en vez de tirar un error, para que la ficha lo
 * muestre como aviso y no como falla.
 */
export async function obtenerTurnosPaciente(params: {
  idPaciente?: number | string | null;
  fresh?: boolean;
}): Promise<TurnosResultado> {
  const { idPaciente, fresh } = params;

  if (!idPaciente) {
    return { turnos: [], fuente: "sin-id-paciente", nuevasVersiones: 0 };
  }

  if (!fresh) {
    const hayLocal = await tieneTurnosLocalesIdPaciente(idPaciente);
    if (hayLocal) {
      return {
        turnos: await listTurnosActualesPorIdPaciente(idPaciente),
        fuente: "local",
        nuevasVersiones: 0,
      };
    }
  }

  const respuesta = await fetchTurnosPaciente({ idPaciente });
  let nuevasVersiones = 0;
  for (const turno of respuesta.turnos) {
    const appointment = mapTurnoToAppointment(turno);
    const r = await upsertTurnoVersionSiCambio(turno, appointment);
    if (r.inserted) nuevasVersiones++;
  }

  return {
    turnos: await listTurnosActualesPorIdPaciente(idPaciente),
    fuente: "vivo",
    nuevasVersiones,
  };
}
