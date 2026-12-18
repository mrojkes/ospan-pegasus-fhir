import { Router } from "express";
import {
  fetchTurnosPaciente,
  fetchEvolucionesPaciente,
  PegasusApiError,
} from "../adapters/pegasus/pegasusClient";
import { mapTurnosToBundle } from "../fhir/mappers/appointment";
import { mapEvolucionesToBundle } from "../fhir/mappers/composition";

export const turnosEvolucionesRouter = Router();

function handlePegasusError(err: unknown, res: import("express").Response) {
  if (err instanceof PegasusApiError) {
    res.status(err.status).json({
      error: err.message,
      pegasusStatus: err.status,
      pegasusBody: err.body,
    });
    return;
  }
  res.status(502).json({
    error: "Error inesperado consultando Pegasus",
    detail: err instanceof Error ? err.message : String(err),
  });
}

/**
 * Proxy crudo + version FHIR de los dos endpoints nuevos de Pegasus
 * (2026-12-17): turnos y evoluciones de un paciente puntual. OJO DE
 * NAMESPACE: /api/pegasus/pacientes/..., NO /api/pegasus/ordenesmedicas/
 * pacientes/... (ese es el de ordenes, existente en ordenesMedicas.ts) --
 * Pegasus los expone en una raiz propia (/api/pacientes/{idPaciente}/...).
 *
 * Sin persistir -- el sync real (local-first + guardar versionado) vive
 * en services/turnos.ts, services/evoluciones.ts y se dispara desde la
 * ficha de estudios del back office.
 */
turnosEvolucionesRouter.get(
  "/api/pegasus/pacientes/:idPaciente/turnos",
  async (req, res) => {
    try {
      const data = await fetchTurnosPaciente({
        idPaciente: req.params.idPaciente,
        desde: req.query.desde ? String(req.query.desde) : undefined,
        hasta: req.query.hasta ? String(req.query.hasta) : undefined,
        cobertura: req.query.cobertura ? Number(req.query.cobertura) : undefined,
        top: req.query.top ? Number(req.query.top) : undefined,
      });
      res.json(data);
    } catch (err) {
      handlePegasusError(err, res);
    }
  }
);

turnosEvolucionesRouter.get(
  "/api/pegasus/pacientes/:idPaciente/evoluciones",
  async (req, res) => {
    try {
      const data = await fetchEvolucionesPaciente({
        idPaciente: req.params.idPaciente,
        desde: req.query.desde ? String(req.query.desde) : undefined,
        hasta: req.query.hasta ? String(req.query.hasta) : undefined,
        tipo: req.query.tipo ? String(req.query.tipo) : undefined,
        top: req.query.top ? Number(req.query.top) : undefined,
      });
      res.json(data);
    } catch (err) {
      handlePegasusError(err, res);
    }
  }
);

turnosEvolucionesRouter.get(
  "/api/fhir/pacientes/:idPaciente/turnos",
  async (req, res) => {
    try {
      const data = await fetchTurnosPaciente({
        idPaciente: req.params.idPaciente,
        desde: req.query.desde ? String(req.query.desde) : undefined,
        hasta: req.query.hasta ? String(req.query.hasta) : undefined,
        cobertura: req.query.cobertura ? Number(req.query.cobertura) : undefined,
        top: req.query.top ? Number(req.query.top) : undefined,
      });
      res.json(mapTurnosToBundle(data.turnos));
    } catch (err) {
      handlePegasusError(err, res);
    }
  }
);

turnosEvolucionesRouter.get(
  "/api/fhir/pacientes/:idPaciente/evoluciones",
  async (req, res) => {
    try {
      const data = await fetchEvolucionesPaciente({
        idPaciente: req.params.idPaciente,
        desde: req.query.desde ? String(req.query.desde) : undefined,
        hasta: req.query.hasta ? String(req.query.hasta) : undefined,
        tipo: req.query.tipo ? String(req.query.tipo) : undefined,
        top: req.query.top ? Number(req.query.top) : undefined,
      });
      res.json(mapEvolucionesToBundle(data.evoluciones));
    } catch (err) {
      handlePegasusError(err, res);
    }
  }
);
