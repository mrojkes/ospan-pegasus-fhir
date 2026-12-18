import type { PegasusEvolucion } from "../../adapters/pegasus/pegasusTypes";
import type { Bundle, Composition } from "../types/r4";
import { fhirId, pegasusSystem, ref } from "./ids";
import { mapPractitioner } from "./practitioner";

/**
 * Evolucion (historia clinica en texto libre) -> Composition de FHIR.
 *
 * `EvolucionRaw` es HTML de presentacion que Pegasus ya define asi en su
 * propia API (mismo criterio de confianza que `EvoOrdenMedica` /
 * `EvoOrdenMedicaResultados` de ordenes medicas -- no es contenido tipeado
 * por un usuario de este back office, es el sistema de origen). Se
 * inserta tal cual dentro del `div` de la Narrative de la seccion, que es
 * donde FHIR espera HTML de presentacion. `EvolucionTexto` (el mismo
 * contenido sin etiquetas) queda ademas en `Composition.title`-adjacent
 * via el campo `text` plano de la seccion -- en realidad FHIR no tiene un
 * lugar separado para "el mismo texto sin HTML", asi que se guarda solo
 * en el Narrative (el raw_pegasus persistido conserva igual los dos
 * campos por separado, por si hiciera falta reprocesar).
 *
 * No todas las evoluciones son sobre la mascota (hay notas internas del
 * personal -- "pase de guardia", "cierre de turno", etc.) -- esto NO se
 * filtra aca: el `TipoNombre` de Pegasus viaja en `Composition.type`, para
 * que quien consuma el recurso decida si la muestra o no.
 */
export function mapEvolucionToComposition(evo: PegasusEvolucion): Composition {
  const id = fhirId("evolucion", evo.IdEvolucion);
  const patientId = fhirId("paciente", evo.IdHub);
  const profesional = mapPractitioner({
    idNativo: evo.IdProfesional,
    nombre: evo.ProfesionalNombre,
  });

  return {
    resourceType: "Composition",
    id,
    identifier: [
      { system: pegasusSystem("id-evolucion"), value: String(evo.IdEvolucion) },
    ],
    status: "final",
    type: { text: evo.TipoNombre },
    subject: ref("Patient", patientId, evo.PacienteNombre),
    date: evo.Fecha,
    author: profesional
      ? [ref("Practitioner", profesional.id!, evo.ProfesionalNombre ?? undefined)]
      : undefined,
    title: `Evolución — ${evo.TipoNombre}`,
    section: [
      {
        title: evo.TipoNombre,
        text: {
          status: "generated",
          div: `<div xmlns="http://www.w3.org/1999/xhtml">${evo.EvolucionRaw}</div>`,
        },
      },
    ],
  };
}

/** Bundle con un Composition por evolucion -- sin dedup, mismo criterio
 * que mapTurnosToBundle. */
export function mapEvolucionesToBundle(evoluciones: PegasusEvolucion[]): Bundle {
  const entries = evoluciones.map((e) => {
    const resource = mapEvolucionToComposition(e);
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
