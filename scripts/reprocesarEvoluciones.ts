import { assertDbConfigured } from "../src/config/env";
import { closePool } from "../src/persistence/db";
import { reprocesarEvoluciones } from "../src/persistence/evolucionRepo";

async function main() {
  assertDbConfigured();
  try {
    console.log("Reprocesando fhir_resource (Composition) de las evoluciones ya sincronizadas...");
    const { revisadas, actualizadas } = await reprocesarEvoluciones();
    console.log(`\nListo: ${revisadas} evolucion(es) revisada(s), ${actualizadas} actualizada(s) con el mapper actual.`);
    if (actualizadas === 0) {
      console.log("(Ninguna necesitaba cambios -- ya estaban al dia con el mapper actual.)");
    }
  } finally {
    await closePool();
  }
}
main().catch((err) => {
  console.error("\nError reprocesando evoluciones:", err instanceof Error ? err.message : err);
  process.exit(1);
});
