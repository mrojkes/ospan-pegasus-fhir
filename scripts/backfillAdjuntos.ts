/**
 * Backfill puntual (2026-12-18) para las ordenes YA sincronizadas antes de
 * que Pegasus empezara a mandar `AdjuntosDetalle`/`UrlConToken`: a
 * diferencia de `reprocesar-bundles`, este SI vuelve a pedirle cada orden
 * a Pegasus en vivo (no alcanza con lo que ya tenemos guardado, porque el
 * campo nuevo simplemente no estaba en el `raw_pegasus` viejo).
 *
 * No inserta versiones nuevas ni toca el historial de estados -- ver el
 * doc-comment de `backfillAdjuntosDetalle()` en ordenMedicaRepo.ts.
 *
 * Uso: npm run backfill-adjuntos
 */
import { assertDbConfigured } from "../src/config/env";
import { closePool } from "../src/persistence/db";
import { backfillAdjuntosDetalle } from "../src/persistence/ordenMedicaRepo";

async function main() {
  assertDbConfigured();

  try {
    console.log(
      "Buscando ordenes ya sincronizadas sin AdjuntosDetalle, para volver a pedirlas a Pegasus..."
    );
    const { revisadas, actualizadas, errores } = await backfillAdjuntosDetalle();

    console.log(
      `\nListo: ${revisadas} orden(es) candidata(s), ${actualizadas} actualizada(s) con AdjuntosDetalle/UrlConToken.`
    );
    if (errores > 0) {
      console.log(
        `${errores} orden(es) no se pudieron volver a pedir a Pegasus (error de red o 404) -- se pueden reintentar corriendo este mismo script de nuevo.`
      );
    }
    if (actualizadas === 0 && errores === 0) {
      console.log(
        "(Ninguna candidata -- o ya estan al dia, o Pegasus todavia no activo el campo para ellas.)"
      );
    }
  } finally {
    await closePool();
  }
}

main().catch((err) => {
  console.error(
    "\nError en el backfill de adjuntos:",
    err instanceof Error ? err.message : err
  );
  process.exit(1);
});
