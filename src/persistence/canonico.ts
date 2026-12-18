/**
 * JSON.stringify "canonico": ordena las claves de cada objeto de forma
 * recursiva. Postgres (columna `jsonb`) NO conserva el orden original de
 * las claves de un objeto al guardarlo -- asi que comparar por texto un
 * recurso recien calculado en JS contra uno que volvio de la base con un
 * JSON.stringify comun casi siempre da "distinto" aunque el contenido sea
 * identico. Los arrays si conservan su orden (son semanticamente
 * distintos si cambia el orden), por eso solo se ordenan los objetos.
 *
 * Factoreado de ordenMedicaRepo.ts (reprocesarBundles) para reusarlo en
 * turnoRepo.ts / evolucionRepo.ts.
 */
export function stringifyCanonico(valor: unknown): string {
  const ordenar = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(ordenar);
    if (v !== null && typeof v === "object") {
      const claves = Object.keys(v as Record<string, unknown>).sort();
      const objetoOrdenado: Record<string, unknown> = {};
      for (const clave of claves) {
        objetoOrdenado[clave] = ordenar((v as Record<string, unknown>)[clave]);
      }
      return objetoOrdenado;
    }
    return v;
  };
  return JSON.stringify(ordenar(valor));
}
