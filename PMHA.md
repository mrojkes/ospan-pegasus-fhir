# Conector Plan Médico Hospital Alemán (PMHA) — Validación de asociado

Consulta en línea el WS del PMHA por número de documento y devuelve si el
socio está **activo** (habilitado) o no, con sus datos.

## Qué se agregó

```
src/adapters/pmha/pmhaTypes.ts     tipos del WS, tal cual los documentó el PMHA
src/adapters/pmha/pmhaClient.ts    token Basic -> Bearer, cache, renovación por 401
src/services/pmhaValidacion.ts     traduce el "estado" (texto) a un código estable
src/routes/pmha.ts                 API /api/pmha/* + pantalla /back-office/pmha
scripts/mockPmhaServer.ts          mock del WS para probar sin red ni credenciales
postman/OSPAN-PMHA.*               colección + environment (sin credenciales)
```

Cambios mínimos en lo existente: `src/index.ts` (+2 líneas, monta
`pmhaRouter`), `src/views/layout.ts` (+1 línea, link "Validar PMHA" en el
menú) y `package.json` (script `pmha:mock`). No se tocó el conector de
Pegasus, el back office ni la App Asociado. No usa base de datos.

## Secrets en Replit

| Variable | Para qué | Obligatoria |
|---|---|---|
| `PMHA_BASIC_TOKEN` | Token Basic que entregó el PMHA (va **sin** la palabra `Basic`). | Sí |
| `PMHA_BASE_URL` | Default `https://ws.hospitalaleman.com/ords/ha`. | No |
| `PMHA_TIMEOUT_MS` | Default 15000. | No |
| `PMHA_TOKEN_MAX_MIN` | Cada cuánto se renueva el Bearer como máximo. Default 50. | No |

**El token Basic no va en el repo** (es público). Solo como Secret.

## Circuito

1. `POST {base}/oauth/token?grant_type=client_credentials` con
   `Authorization: Basic {PMHA_BASIC_TOKEN}` → `access_token`.
2. `POST {base}/ospan/datosSociosNrodoc` con `Authorization: Bearer …` y
   body `{"ingNrodoc": 12345678}`.
3. Si responde **401**, el Bearer venció: se pide otro y se reintenta **una**
   vez. Si vuelve a dar 401, se informa el error.

El Bearer se guarda en memoria del proceso y lo comparten todas las
consultas (si llegan varias a la vez sin token, se pide uno solo). El PMHA
informa `expires_in: 3600000` sin aclarar la unidad, así que no se confía
en ese número: se renueva a los 50 minutos como máximo, y siempre ante un 401.

## Estados

El WS informa el estado como texto. Se normaliza (sin tildes ni
mayúsculas) y se traduce así:

| Texto del PMHA | `estado` | `habilitado` |
|---|---|---|
| El socio esta activo. | `activo` | **true** |
| El socio esta inactivo. | `inactivo` | false |
| El socio familiar esta Inactivo. | `familiar_inactivo` | false |
| El socio esta inhibido. | `inhibido` | false |
| El socio se activará el DD/MM/YYYY | `activacion_futura` (+ `fechaActivacion` ISO) | false |
| El socio esta de licencia. | `licencia` | false |
| `validacion: 0` | `no_encontrado` | false |
| cualquier otro texto | `desconocido` | false |

Solo `activo` habilita. Un texto nuevo que el PMHA agregue cae en
`desconocido` (no habilita) en vez de interpretarse mal.

## API

`GET /api/pmha/socios/:documento` — acepta `30123456`, `30.123.456` o con
espacios; entre 6 y 9 dígitos.

```json
{
  "documento": 20000001,
  "encontrado": true,
  "habilitado": true,
  "estado": "activo",
  "estadoTexto": "El socio esta activo.",
  "fechaActivacion": null,
  "socio": { "apellidos": "GOMEZ", "nombres": "PABLO ALBERTO",
             "email": "gomez@example.com", "nroSocio": 123456,
             "nroFamiliar": 1, "deuda": 0, "prioridad": 0 },
  "mensajeValidacion": "OK",
  "consultadoEn": "2026-10-15T12:53:29.000Z",
  "duracionMs": 81,
  "tokenRenovado": false,
  "raw": { "...": "respuesta del WS sin tocar" }
}
```

Errores: `400` documento inválido · `503` falta `PMHA_BASIC_TOKEN` · `502`
el PMHA no responde, rechaza el token o devuelve error (con `etapa`:
`token` / `consulta` / `red` y el detalle del PMHA).

Detalles ya contemplados: `apellidos` viene con espacio al final (se
recorta); el ejemplo de la doc trae el mail como
`[x@y.com](mailto:x@y.com)` — si llega así, se extrae la dirección.

## Pantalla

`/back-office/pmha` — campo de documento, veredicto grande (habilitado /
no habilitado / no encontrado), datos del socio y la respuesta cruda del WS
desplegable.

## Probar sin el PMHA

```
npm run pmha:mock                       # WS falso en :4002, tokens vencen a los 30 s
PMHA_BASE_URL=http://localhost:4002/ords/ha PMHA_BASIC_TOKEN=mock npm run dev
```

Documentos del mock: `20000001` activo · `20000002` inactivo · `20000003`
familiar inactivo · `20000004` inhibido · `20000005` se activa el
01/11/2026 · `20000006` licencia · cualquier otro, no existe.

## Qué se probó (contra el mock)

Los seis estados más "no existe"; documento con puntos; documento con
letras y demasiado corto (400); vencimiento del Bearer (401 → token nuevo →
reintento, `tokenRenovado: true`); sin `PMHA_BASIC_TOKEN` (503 con mensaje
claro); WS caído (502); pantalla renderizada en navegador; `npm run
typecheck` limpio. **Falta probar contra el WS real del PMHA** (desde el
entorno de desarrollo no se llega a `ws.hospitalaleman.com`).

## Pendientes

- Primera prueba contra el WS real: confirmar el formato real de `email`,
  la unidad de `expires_in` y que `ingNrodoc` acepta documentos de 7 dígitos.
- Confirmar con el PMHA si el WS restringe por IP (si sí, habilitar la de Replit).
- Definir qué significan `prioridad` y `nrofam` (titular = 1?) y si
  `deuda > 0` debe bloquear aunque el estado sea activo.
- Integrarlo donde se use: alta de afiliado, App Asociado, back office de
  solicitudes. Evaluar mapearlo a FHIR `CoverageEligibilityResponse`.
- Auth del back office (igual que el resto).
