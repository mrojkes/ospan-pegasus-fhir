/**
 * Mock local de la API de Pegasus, SOLO para probar el backend de punta a
 * punta sin depender de la red/token reales. No se envia ni se usa en
 * produccion -- vive en scripts/, no en src/.
 */
import express from "express";

const app = express();
const PORT = 4001;

const ordenBase = {
  IdOrdenMedica: 36988,
  Fecha: "2026-08-31T09:00:00",
  IdEstado: 1,
  EstadoNombre: "Pendiente de realizacion",
  IdSucursal: 3,
  SucursalNombre: "Ruiz Huidobro",
  IdMedico: 55,
  MedicoNombre: "Gianoni Laura",
  MedicoMatricula: null,
  IdServicio: 6,
  ServicioNombre: "Diagnostico x imagenes",
  IdCobertura: 1,
  CoberturaNombre: "OSPAN",
  NroAfiliado: "29317482",
  IdPaciente: 117823,
  IdHub: "pet_a1b2c3d4e5f6789",
  PacienteNombre: "Bamba guzman",
  PacienteFechaNac: "2021-02-10",
  EspecieNombre: "Felino",
  RazaNombre: "Siames",
  IdTutor: 9001,
  TutorNombre: "Galan, Mariana",
  TutorDocumento: 29317482,
  Diagnostico: "control",
  Notas: null,
  EvoOrdenMedica: "Solicito:<br>113 ECOGRAFIA ABDOMINAL<br><br>Diagnóstico: control",
  EvoOrdenMedicaResultados:
    "<p><strong>ECOGRAFIA ABDOMINAL &nbsp;</strong><br><small><i></i></small></p><p><h4>Detalle</h4><p>sin hallazgos patológicos</p></p>",
  Informe: null,
  FechaResultados: null,
  Recetario_Url: null,
  CantidadItems: 1,
  ImporteTotal: 0,
  Items: [
    {
      IdOrdenMedicaItem: 61215,
      IdOrdenMedica: 36988,
      IdSku: 113,
      Descripcion: "ECOGRAFIA ABDOMINAL",
      Indicaciones: null,
      Realizada: true,
      Notas: null,
      NumValor: null,
      TextValor: null,
      Valor: "&nbsp;", // como llega de Panda cuando no hay valor cargado -- ver observation.ts
      Unidad: null,
      ValoresReferencia: null,
      IdProfesionalRealiza: 2380,
      ProfesionalRealiza: "Alvarez Lorena",
      MatriculaRealiza: null,
      Importe: 0,
    },
  ],
  Adjuntos: [
    "https://panda.pegasusvet-his.com.ar/_files/repositorio/a2748316-x.pdf",
  ],
  AdjuntosDetalle: [
    {
      IdAdjunto: 7001,
      Nombre: "Ecografia abdominal.pdf",
      Url: "https://panda.pegasusvet-his.com.ar/_files/repositorio/a2748316-x.pdf",
      // Shape real confirmada 2026-12-18 contra producción: un endpoint de
      // la propia API (mismo host que PEGASUS_BASE_URL), SIN token en la
      // query string -- exige el header Authorization: Bearer <token>,
      // igual que cualquier otro endpoint (ver ruta de abajo, que simula
      // exactamente el 401 real).
      UrlConToken: `http://localhost:${PORT}/api/ordenesmedicas/36988/adjuntos/7001`,
    },
  ],
};

// Token que este mock exige para servir adjuntos -- en la vida real es
// PEGASUS_TOKEN (el mismo que ya se usa para toda la API).
const MOCK_TOKEN = "mock-token-e2e";

const ordenNoOspan = {
  ...ordenBase,
  IdOrdenMedica: 40010,
  IdHub: null,
  IdCobertura: 2,
  CoberturaNombre: "Particular",
  IdPaciente: 999111,
  PacienteNombre: "Rocco",
  IdTutor: 9002,
  TutorNombre: "Perez, Juan",
  TutorDocumento: 20111222,
  IdEstado: 3,
  EstadoNombre: "Realizada",
};

// Estado mutable simple para poder simular un cambio de estado entre syncs
let estadoActualOrden36988 = 1;

app.get("/api/ordenesmedicas", (req, res) => {
  const idHub = req.query.id_hub;
  if (!idHub) return res.status(400).json({ error: "id_hub requerido" });
  if (idHub !== "pet_a1b2c3d4e5f6789") {
    return res.json({ id_hub: idHub, cantidad: 0, ordenes: [] });
  }
  const orden = { ...ordenBase, IdEstado: estadoActualOrden36988, EstadoNombre: estadoActualOrden36988 === 1 ? "Pendiente de realizacion" : "Realizada" };
  res.json({ id_hub: idHub, cantidad: 1, ordenes: [orden] });
});

app.get("/api/ordenesmedicas/porfecha", (req, res) => {
  const desde = String(req.query.desde ?? "");
  if (!desde) return res.status(400).json({ error: "desde requerido" });
  // "avanza" el estado en cada sync para poder ver el versionado en accion
  estadoActualOrden36988 = estadoActualOrden36988 === 1 ? 3 : 1;
  const orden = { ...ordenBase, IdEstado: estadoActualOrden36988, EstadoNombre: estadoActualOrden36988 === 1 ? "Pendiente de realizacion" : "Realizada" };
  res.json({
    desde,
    hasta: String(req.query.hasta ?? desde),
    cantidad: 2,
    truncado: false,
    ordenes: [orden, ordenNoOspan],
  });
});

app.get("/api/ordenesmedicas/pacientes", (req, res) => {
  const doc = String(req.query.documento_tutor ?? "");
  if (!doc) return res.status(400).json({ error: "documento_tutor requerido" });
  if (doc !== "29317482") {
    return res.json({ documento_tutor: doc, cantidad: 0, truncado: false, pacientes: [] });
  }
  res.json({
    documento_tutor: doc,
    cantidad: 1,
    truncado: false,
    pacientes: [
      {
        IdPaciente: 117823,
        IdHub: "pet_a1b2c3d4e5f6789",
        PacienteNombre: "Bamba guzman",
        PacienteFechaNac: "2021-02-10T00:00:00",
        EspecieNombre: "Felino",
        RazaNombre: "Siames",
        IdCobertura: 1,
        CoberturaNombre: "OSPAN",
        EsOspan: 1,
        IdTutor: 9001,
        TutorNombre: "Galan, Mariana",
        TutorDocumento: 29317482,
        CantidadOrdenes: 1,
        UltimaOrden: "2026-08-31T09:00:00",
      },
    ],
  });
});

app.get("/api/ordenesmedicas/pacientes/:idPaciente/ordenes", (req, res) => {
  const id = Number(req.params.idPaciente);
  if (id === 999111) {
    return res.json({ cantidad: 1, truncado: false, ordenes: [ordenNoOspan] });
  }
  res.json({ cantidad: 0, truncado: false, ordenes: [] });
});

app.get("/api/ordenesmedicas/:id", (req, res) => {
  if (Number(req.params.id) === ordenBase.IdOrdenMedica) {
    return res.json(ordenBase);
  }
  res.status(404).json({ error: "no encontrada" });
});

// -----------------------------------------------------------------------
// Turnos / Evoluciones (2026-12-17) -- namespace propio /api/pacientes/...,
// NO /api/ordenesmedicas/pacientes/... (ver nota en pegasusTypes.ts).
// -----------------------------------------------------------------------

const turnoBase = {
  IdTurno: 5001,
  FechaHora: "2026-12-20T10:00:00",
  IdEstado: 1,
  EstadoNombre: "Confirmado",
  IdAgenda: 12,
  AgendaNombre: "Agenda Gianoni manana",
  IdSede: 3,
  SedeNombre: "Ruiz Huidobro",
  IdEspecialidad: 6,
  EspecialidadNombre: "Diagnostico x imagenes",
  IdProfesional: 55,
  ProfesionalNombre: "Gianoni Laura",
  IdPaciente: 117823,
  IdHub: "pet_a1b2c3d4e5f6789",
  PacienteNombre: "Bamba guzman",
  IdTutor: 9001,
  TutorNombre: "Galan, Mariana",
  TutorDocumento: 29317482,
  Notas: null,
};

// Estado mutable simple, mismo criterio que estadoActualOrden36988 --
// permite ver el versionado de turnos en accion entre dos syncs.
let estadoActualTurno5001 = 1;

app.get("/api/pacientes/:idPaciente/turnos", (req, res) => {
  const id = Number(req.params.idPaciente);
  if (id !== 117823) {
    return res.json({ cantidad: 0, truncado: false, turnos: [] });
  }
  estadoActualTurno5001 = estadoActualTurno5001 === 1 ? 3 : 1;
  const turno = {
    ...turnoBase,
    IdEstado: estadoActualTurno5001,
    EstadoNombre: estadoActualTurno5001 === 1 ? "Confirmado" : "Realizado",
  };
  res.json({ cantidad: 1, truncado: false, turnos: [turno] });
});

const evolucionBase = {
  IdEvolucion: 8001,
  Fecha: "2026-12-18T14:30:00",
  IdTipo: 1,
  TipoNombre: "Evolucion clinica",
  EvolucionRaw: "<p><strong>Control post-quirurgico</strong><br>Buena evolucion, sin signos de infeccion.</p>",
  EvolucionTexto: "Control post-quirurgico. Buena evolucion, sin signos de infeccion.",
  IdProfesional: 55,
  ProfesionalNombre: "Gianoni Laura",
  IdPaciente: 117823,
  IdHub: "pet_a1b2c3d4e5f6789",
  PacienteNombre: "Bamba guzman",
};

const evolucionInterna = {
  ...evolucionBase,
  IdEvolucion: 8002,
  Fecha: "2026-12-18T20:00:00",
  IdTipo: 2,
  TipoNombre: "Pase de guardia",
  EvolucionRaw: "<p>Paciente internado, control cada 6hs.</p>",
  EvolucionTexto: "Paciente internado, control cada 6hs.",
};

app.get("/api/pacientes/:idPaciente/evoluciones", (req, res) => {
  const id = Number(req.params.idPaciente);
  if (id !== 117823) {
    return res.json({ cantidad: 0, truncado: false, evoluciones: [] });
  }
  const tipo = req.query.tipo ? String(req.query.tipo) : undefined;
  const todas = [evolucionBase, evolucionInterna];
  const evoluciones = tipo ? todas.filter((e) => e.TipoNombre === tipo) : todas;
  res.json({ cantidad: evoluciones.length, truncado: false, evoluciones });
});

// Simula el endpoint real de descarga de adjunto "con token": exige
// Authorization: Bearer <token> como header, no como query string. El
// mensaje de error replica textual el que devolvió Pegasus real
// (encontrado probando en Replit el 2026-12-18).
app.get("/api/ordenesmedicas/:id/adjuntos/:idAdjunto", (req, res) => {
  const auth = req.header("Authorization") ?? "";
  if (auth !== `Bearer ${MOCK_TOKEN}`) {
    return res.status(401).json({
      estado: "error",
      mensaje: "Falta el header 'Authorization: Bearer <token>'.",
    });
  }
  res.setHeader("Content-Type", "application/pdf");
  res.send(Buffer.from("%PDF-1.4 mock adjunto de prueba"));
});

app.listen(PORT, () => {
  console.log(`Mock Pegasus escuchando en http://localhost:${PORT}`);
});
