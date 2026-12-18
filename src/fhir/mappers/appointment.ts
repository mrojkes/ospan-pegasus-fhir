import type { PegasusTurno } from "../../adapters/pegasus/pegasusTypes";
import type { Appointment, AppointmentStatus, Bundle, Location } from "../types/r4";
import { fhirId, pegasusSystem, ref } from "./ids";
import { mapPractitioner } from "./practitioner";

/**
 * IdEstado de un turno -> Appointment.status de FHIR.
 *
 * Pegasus todavia no nos paso la tabla completa de codigos de estado de
 * turno (a diferencia de ordenes medicas, que si la tiene documentada --
 * ver PEGASUS_ESTADOS en pegasusTypes.ts). Hasta tenerla, se adivina por
 * texto de `EstadoNombre` (insensible a mayusculas/acentos) con un
 * fallback razonable a "booked". El valor ORIGINAL de Pegasus (IdEstado +
 * EstadoNombre) se preserva siempre, sin perdida, en una extension --
 * mismo criterio que `estado-origen-pegasus` en serviceRequest.ts -- asi
 * que ningun matiz se pierde aunque la adivinanza de arriba no sea
 * perfecta.
 */
function adivinarStatus(estadoNombre: string): AppointmentStatus {
  const t = estadoNombre
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, ""); // saca acentos

  if (t.includes("cancel")) return "cancelled";
  if (t.includes("no-show") || t.includes("no show") || t.includes("ausente")) return "noshow";
  if (t.includes("realizad") || t.includes("atendid") || t.includes("fulfilled")) return "fulfilled";
  if (t.includes("confirmad")) return "booked";
  if (t.includes("pendiente") || t.includes("solicitad") || t.includes("propuest")) return "pending";
  if (t.includes("espera") || t.includes("waitlist")) return "waitlist";
  return "booked";
}

function estadoOrigenExtension(turno: PegasusTurno) {
  return {
    url: "http://ospan.org.ar/fhir/StructureDefinition/estado-origen-pegasus",
    valueCodeableConcept: {
      coding: [
        {
          system: pegasusSystem("estado-turno"),
          code: String(turno.IdEstado),
          display: turno.EstadoNombre,
        },
      ],
      text: turno.EstadoNombre,
    },
  };
}

/** Sede de un turno -> Location. A diferencia de la Sucursal de ordenes
 * medicas (modelada como Organization, rol "prov"), acá se usa Location:
 * una sede de atencion es, en FHIR, mas precisamente un lugar que una
 * organizacion. */
export function mapSedeLocation(turno: PegasusTurno): Location | null {
  if (!turno.IdSede && !turno.SedeNombre) return null;
  const id = turno.IdSede
    ? fhirId("sede", turno.IdSede)
    : fhirId("sede", `nombre-${turno.SedeNombre}`);
  return {
    resourceType: "Location",
    id,
    identifier: turno.IdSede
      ? [{ system: pegasusSystem("id-sede"), value: String(turno.IdSede) }]
      : undefined,
    status: "active",
    name: turno.SedeNombre,
  };
}

export function mapTurnoToAppointment(turno: PegasusTurno): Appointment {
  const id = fhirId("turno", turno.IdTurno);
  const patientId = fhirId("paciente", turno.IdHub);
  const profesional = mapPractitioner({
    idNativo: turno.IdProfesional,
    nombre: turno.ProfesionalNombre,
  });
  const sede = mapSedeLocation(turno);

  return {
    resourceType: "Appointment",
    id,
    identifier: [
      { system: pegasusSystem("id-turno"), value: String(turno.IdTurno) },
    ],
    status: adivinarStatus(turno.EstadoNombre),
    serviceType: turno.EspecialidadNombre
      ? [{ text: turno.EspecialidadNombre }]
      : undefined,
    description: turno.AgendaNombre
      ? `Agenda: ${turno.AgendaNombre}`
      : undefined,
    start: turno.FechaHora,
    comment: turno.Notas ?? undefined,
    participant: [
      {
        actor: ref("Patient", patientId, turno.PacienteNombre),
        required: "required",
        status: "accepted",
      },
      ...(profesional
        ? [
            {
              actor: ref("Practitioner", profesional.id!, turno.ProfesionalNombre ?? undefined),
              required: "required" as const,
              status: "accepted" as const,
            },
          ]
        : []),
      ...(sede
        ? [
            {
              actor: ref("Location", sede.id!, turno.SedeNombre),
              required: "required" as const,
              status: "accepted" as const,
            },
          ]
        : []),
    ],
    extension: [estadoOrigenExtension(turno)],
  };
}

/** Bundle con un Appointment por turno -- sin dedup (cada turno es un
 * recurso propio, a diferencia del Bundle de ordenes que combina varios
 * recursos derivados de una misma orden). */
export function mapTurnosToBundle(turnos: PegasusTurno[]): Bundle {
  const entries = turnos.map((t) => {
    const resource = mapTurnoToAppointment(t);
    return {
      fullUrl: `urn:uuid:${resource.resourceType}-${resource.id}`,
      resource,
      search: { mode: "match" as const },
    };
  });
  return {
    resourceType: "Bundle",
    type: "collection",
    timestamp: new Date().toISOString(),
    total: entries.length,
    entry: entries,
  };
}
