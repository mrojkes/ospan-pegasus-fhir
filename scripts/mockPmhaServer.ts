/**
 * Mock local del WS del Plan Médico Hospital Alemán, SOLO para probar sin
 * red ni credenciales reales. Vive en scripts/, no en src/.
 *
 *   npm run pmha:mock        -> http://localhost:4002/ords/ha
 *   PMHA_BASE_URL=http://localhost:4002/ords/ha  PMHA_BASIC_TOKEN=mock  npm run dev
 *
 * Documentos de prueba:
 *   20000001 activo · 20000002 inactivo · 20000003 familiar inactivo
 *   20000004 inhibido · 20000005 se activará · 20000006 de licencia
 *   cualquier otro -> no existe
 *
 * Los bearer vencen a los PMHA_MOCK_TTL_SEG segundos (default 30), para
 * poder ver el circuito de renovación por 401.
 */
import express from "express";

const app = express();
app.use(express.json());
const PORT = Number(process.env.PMHA_MOCK_PORT ?? 4002);
const TTL_SEG = Number(process.env.PMHA_MOCK_TTL_SEG ?? 30);

const tokens = new Map<string, number>(); // token -> vence (ms)

const base = { deuda: 0, mensajeValidacion: "OK", nrofam: 1, prioridad: 0, success: 1, validacion: 1 };
const socios: Record<number, object> = {
  20000001: { ...base, apellidos: "GOMEZ ", nombres: "PABLO ALBERTO", email: "gomez@example.com", estado: "El socio esta activo.", nrosoc: 123456 },
  20000002: { ...base, apellidos: "FULANO ", nombres: "JORGE PEDRO", email: "[fulano@example.com](mailto:fulano@example.com)", estado: "El socio esta inactivo.", nrosoc: 111111 },
  20000003: { ...base, apellidos: "PEREZ ", nombres: "ANA", email: "perez@example.com", estado: "El socio familiar esta Inactivo.", nrosoc: 222222, nrofam: 2 },
  20000004: { ...base, apellidos: "LOPEZ ", nombres: "MARIA", email: "lopez@example.com", estado: "El socio esta inhibido.", nrosoc: 333333, deuda: 15400 },
  20000005: { ...base, apellidos: "DIAZ ", nombres: "JUAN", email: "diaz@example.com", estado: "El socio se activará el 01/11/2026", nrosoc: 444444 },
  20000006: { ...base, apellidos: "RUIZ ", nombres: "CLARA", email: "ruiz@example.com", estado: "El socio esta de licencia.", nrosoc: 555555 },
};

app.post("/ords/ha/oauth/token", (req, res) => {
  const auth = req.header("authorization") ?? "";
  if (req.query.grant_type !== "client_credentials" || !/^Basic \S+$/.test(auth)) {
    return res.status(401).json({ error: "unauthorized" });
  }
  const token = `mock-${Math.random().toString(36).slice(2)}..`;
  tokens.set(token, Date.now() + TTL_SEG * 1000);
  res.json({ access_token: token, token_type: "bearer", expires_in: 3600000 });
});

app.post("/ords/ha/ospan/datosSociosNrodoc", (req, res) => {
  const m = (req.header("authorization") ?? "").match(/^Bearer (\S+)$/);
  const vence = m ? tokens.get(m[1]) : undefined;
  if (!vence || vence < Date.now()) return res.status(401).json({ error: "token vencido" });

  const nro = Number(req.body?.ingNrodoc);
  res.json(
    socios[nro] ?? {
      mensajeValidacion: "No se encontro socio para el numero de documento",
      success: 1,
      validacion: 0,
    }
  );
});

app.listen(PORT, () =>
  console.log(`Mock PMHA en http://localhost:${PORT}/ords/ha (tokens vencen a los ${TTL_SEG}s)`)
);
