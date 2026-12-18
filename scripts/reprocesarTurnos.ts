import { assertDbConfigured } from "../src/config/env";
import { closePool } from "../src/persistence/db";
import { reprocesarTurnos } from "../src/persistence/turnoRepo";

async function main() {
  assertDbConfigured();
  try {
    console.log("Reprocesando fhir_resource (Appointment) de los turnos ya sincronizados...");
    const { revisadas, actualizadas } = await reprocesarTurnos();
    console.log(`\nListo: ${revisadas} turno(s) revisado(s), ${actualizadas} actualizado(s) con el mapper actual.`);
    if (actualizadas === 0) {
      console.log("(Ninguno necesitaba cambios -- ya estaban al dia con el mapper actual.)");
    }
  } finally {
    await closePool();
  }
}
main().catch((err) => {
  console.error("\nError reprocesando turnos:", err instanceof Error ? err.message : err);
  process.exit(1);
});
