import type { PegasusOrdenMedica } from "../../adapters/pegasus/pegasusTypes";
import type { DocumentReference } from "../types/r4";
import { fhirId, pegasusSystem, ref } from "./ids";

function guessContentType(url: string): string | undefined {
  const lower = url.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  return undefined;
}

/**
 * Hasta 2026-12-17, la unica via era `Adjuntos` (string[]): URLs directas
 * al repositorio, SIN autenticacion (cualquiera con el link accede al
 * estudio, para siempre) -- la doc pedia explicitamente no publicarlas, no
 * mandarlas por mail y no guardarlas en logs.
 *
 * Desde esa fecha, cada orden trae ademas `AdjuntosDetalle`: los MISMOS
 * archivos, identificados (Nombre) y con `UrlConToken` -- una URL que baja
 * el archivo autenticado con el token de la API, en vez del link directo
 * sin credenciales. Este mapper prioriza `AdjuntosDetalle` cuando esta
 * presente (mismo set de archivos, mejor identificados y ahora
 * autenticados); si una orden no lo trae (sincronizada antes de este
 * cambio, o un HIS que todavia no lo soporte), cae al array viejo
 * `Adjuntos` como antes. La advertencia de "no loguear el body" sigue
 * aplicando igual a ambos casos.
 */
export function mapDocumentReferences(
  orden: PegasusOrdenMedica
): DocumentReference[] {
  const patientId = fhirId("paciente", orden.IdHub);
  const ordenId = fhirId("orden", orden.IdOrdenMedica);

  const base = (idx: number, url: string, nombre?: string | null) => ({
    resourceType: "DocumentReference" as const,
    id: fhirId("adjunto", `${orden.IdOrdenMedica}-${idx}`),
    identifier: [
      {
        system: pegasusSystem("adjunto-url"),
        value: url,
      },
    ],
    status: "current" as const,
    type: { text: nombre || "Adjunto de orden medica" },
    subject: ref("Patient", patientId, orden.PacienteNombre),
    date: orden.Fecha,
    content: [
      {
        attachment: {
          url,
          title: nombre ?? undefined,
          contentType: guessContentType(url),
        },
      },
    ],
    context: {
      related: [ref("ServiceRequest", ordenId, `Orden #${orden.IdOrdenMedica}`)],
    },
  });

  if (orden.AdjuntosDetalle && orden.AdjuntosDetalle.length > 0) {
    return orden.AdjuntosDetalle.map((a, idx) =>
      base(idx, a.UrlConToken || a.Url || "", a.Nombre)
    );
  }

  return (orden.Adjuntos ?? []).map((url, idx) => base(idx, url));
}
