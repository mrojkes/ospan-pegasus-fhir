import { Router } from "express";
import { escapeHtml, renderPage } from "../views/layout";
import {
  PmhaApiError,
  pmhaBaseUrl,
  pmhaConfigurado,
} from "../adapters/pmha/pmhaClient";
import {
  ETIQUETA_ESTADO,
  parsearDocumento,
  validarAsociadoPmha,
  type EstadoPmha,
  type ValidacionAsociadoPmha,
} from "../services/pmhaValidacion";

/**
 * Interoperabilidad con el Plan Médico Hospital Alemán (PMHA):
 *  - API:          GET /api/pmha/socios/:documento
 *  - Back office:  GET /back-office/pmha?documento=...
 */
export const pmhaRouter = Router();

function errorAJson(e: unknown): { status: number; body: Record<string, unknown> } {
  if (e instanceof PmhaApiError) {
    const status = e.etapa === "config" ? 503 : 502;
    return {
      status,
      body: {
        error: e.message,
        etapa: e.etapa,
        statusPmha: e.status || null,
        detallePmha: e.body ?? null,
      },
    };
  }
  return { status: 500, body: { error: (e as Error)?.message ?? String(e) } };
}

// ---------------------------------------------------------------------
// API JSON
// ---------------------------------------------------------------------
pmhaRouter.get("/api/pmha/socios/:documento", async (req, res) => {
  const doc = parsearDocumento(req.params.documento);
  if (!doc.ok) return res.status(400).json({ error: doc.error });

  try {
    const r = await validarAsociadoPmha(doc.documento);
    res.json(r);
  } catch (e) {
    const { status, body } = errorAJson(e);
    console.warn(`[PMHA] consulta fallida (${status}): ${body.error}`);
    res.status(status).json(body);
  }
});

// ---------------------------------------------------------------------
// Pantalla
// ---------------------------------------------------------------------
const CLASE_BADGE: Record<EstadoPmha, string> = {
  activo: "ok",
  inactivo: "danger",
  familiar_inactivo: "danger",
  inhibido: "danger",
  activacion_futura: "warn",
  licencia: "warn",
  no_encontrado: "neutral",
  desconocido: "warn",
};

function fechaAR(iso: string | null): string {
  if (!iso) return "";
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

function renderResultado(r: ValidacionAsociadoPmha): string {
  const badge = `<span class="badge ${CLASE_BADGE[r.estado]} pmha-badge">${escapeHtml(
    ETIQUETA_ESTADO[r.estado]
  )}</span>`;

  const veredicto = r.habilitado
    ? `<div class="pmha-veredicto ok">✔ Asociado habilitado</div>`
    : r.encontrado
    ? `<div class="pmha-veredicto no">✖ Asociado NO habilitado</div>`
    : `<div class="pmha-veredicto neutro">Sin socio para el documento ${escapeHtml(
        r.documento
      )}</div>`;

  let cuerpo = "";
  if (r.socio) {
    const s = r.socio;
    const filas: [string, string][] = [
      ["Apellido y nombre", `${s.apellidos}, ${s.nombres}`],
      ["Documento", String(r.documento)],
      ["Nro. de socio", s.nroSocio != null ? String(s.nroSocio) : "—"],
      ["Nro. de familiar", s.nroFamiliar != null ? String(s.nroFamiliar) : "—"],
      ["Email", s.email ?? "—"],
      ["Deuda", s.deuda != null ? String(s.deuda) : "—"],
      ["Prioridad", s.prioridad != null ? String(s.prioridad) : "—"],
      ["Estado informado por el PMHA", r.estadoTexto ?? "—"],
    ];
    if (r.fechaActivacion)
      filas.push(["Fecha de activación", fechaAR(r.fechaActivacion)]);

    cuerpo = `
      <table class="pmha-datos">
        ${filas
          .map(
            ([k, v]) =>
              `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`
          )
          .join("")}
      </table>`;
  } else {
    cuerpo = `<p class="muted">${escapeHtml(r.mensajeValidacion)}</p>`;
  }

  return `
    <div class="card">
      <div class="pmha-cabecera">${veredicto}${badge}</div>
      ${cuerpo}
      <p class="muted" style="font-size:12px;margin-top:14px">
        Consultado ${escapeHtml(new Date(r.consultadoEn).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" }))}
        · ${r.duracionMs} ms${r.tokenRenovado ? " · se renovó el token (había vencido)" : ""}
      </p>
      <details>
        <summary>Ver respuesta cruda del WS</summary>
        <pre class="pmha-json">${escapeHtml(JSON.stringify(r.raw, null, 2))}</pre>
      </details>
    </div>`;
}

pmhaRouter.get("/back-office/pmha", async (req, res) => {
  const entrada = typeof req.query.documento === "string" ? req.query.documento : "";
  let resultadoHtml = "";

  if (!pmhaConfigurado()) {
    resultadoHtml += `<div class="aviso">Falta cargar el Secret <code>PMHA_BASIC_TOKEN</code>. Sin él no se puede pedir token al WS del PMHA.</div>`;
  }

  if (entrada) {
    const doc = parsearDocumento(entrada);
    if (!doc.ok) {
      resultadoHtml += `<div class="error">${escapeHtml(doc.error)}</div>`;
    } else {
      try {
        resultadoHtml += renderResultado(await validarAsociadoPmha(doc.documento));
      } catch (e) {
        const { body } = errorAJson(e);
        resultadoHtml += `<div class="error"><strong>No se pudo validar.</strong> ${escapeHtml(
          body.error
        )}${
          body.detallePmha
            ? `<details><summary>Detalle del PMHA</summary><pre class="pmha-json">${escapeHtml(
                JSON.stringify(body.detallePmha, null, 2)
              )}</pre></details>`
            : ""
        }</div>`;
      }
    }
  }

  res.send(
    renderPage(
      "Plan Médico Hospital Alemán",
      `
      <style>
        .pmha-cabecera { display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:8px; }
        .pmha-veredicto { font-size:18px; font-weight:600; }
        .pmha-veredicto.ok { color: var(--ok); }
        .pmha-veredicto.no { color: var(--danger); }
        .pmha-veredicto.neutro { color: var(--muted); }
        .pmha-badge { font-size:12px; }
        .pmha-datos th { width: 240px; text-transform:none; font-size:13px; }
        .pmha-json { background: var(--bg); border:1px solid var(--border); border-radius:8px; padding:10px; font-size:12px; overflow:auto; }
        .pmha-form { display:flex; gap:10px; align-items:flex-end; flex-wrap:wrap; }
        .pmha-form > div { flex: 1 1 220px; }
        .pmha-form button { margin-top:0; }
      </style>
      <div class="card">
        <h2>Validar asociado · Plan Médico Hospital Alemán</h2>
        <p class="muted">Consulta en línea el WS del PMHA por número de documento y muestra si el socio está activo.</p>
        <form method="get" action="/back-office/pmha" class="pmha-form">
          <div>
            <label for="documento">Número de documento</label>
            <input type="text" id="documento" name="documento" inputmode="numeric"
                   autocomplete="off" autofocus placeholder="Ej. 30123456"
                   value="${escapeHtml(entrada)}" />
          </div>
          <button type="submit">Validar</button>
        </form>
        <p class="muted" style="font-size:12px;margin-bottom:0">WS: ${escapeHtml(pmhaBaseUrl())}</p>
      </div>
      ${resultadoHtml}`,
      "/back-office/pmha"
    )
  );
});
