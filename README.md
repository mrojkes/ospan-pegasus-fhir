# OSPAN · Pegasus (Panda) → FHIR

Backend que consulta la API de **Pegasus (Panda HIS)** para órdenes
médicas veterinarias, las transforma a recursos **FHIR R4**, las persiste
**versionadas por estado** en Postgres, y las cruza contra el **padrón
OSPAN/OMINT** (Postgres, AWS) para poder buscar pacientes. Incluye un back
office server-side mínimo para poder mostrarlo de punta a punta.

Dos capas, dos momentos:

- **v1 — conector** (`/api/pegasus/*`, `/api/fhir/*`): proxy + transformador
  FHIR en memoria, sin persistir. Sigue andando igual que antes.
- **v2 — prototipo** (`/back-office/*`): sincroniza por fecha, persiste
  versionado, busca pacientes cruzando padrón + Pegasus, muestra estudios
  con sus adjuntos, y arma reportes. Es lo nuevo de esta vuelta.

## Qué resuelve hoy

- Proxy autenticado hacia Pegasus, incluyendo los endpoints nuevos: por
  fecha (`/porfecha`, todas las coberturas), por documento del tutor
  (`/pacientes`) y por paciente (`/pacientes/{idPaciente}/ordenes`, única
  vía para mascotas que no son de OSPAN).
- **Turnos y Evoluciones** (2026-12-17, nuevo): `GET
  /api/pacientes/{idPaciente}/turnos` y `GET
  /api/pacientes/{idPaciente}/evoluciones` -- mismo token, namespace
  propio (no es parte de `/api/ordenesmedicas/*`). Transformados a
  **Appointment** / **Composition** (FHIR R4) y persistidos versionados
  igual que las órdenes. Se muestran en la misma ficha de estudios.
- Transformación de cada orden médica a un **Bundle FHIR R4**.
- Persistencia **versionada por estado** en Postgres (schema `fhir_repo`,
  propio de este backend): cada vez que una orden cambia de estado
  (`IdEstado`) se guarda una fila nueva, nunca se pisa la anterior. Mismo
  criterio para turnos (por `IdEstado`) y evoluciones (por cambio de
  contenido, ver sección de persistencia más abajo).
- Búsqueda de paciente cruzando el **padrón OSPAN/OMINT** (schema
  `padron`, de solo lectura) con Pegasus en vivo.
- Ficha de estudios: local-first (si ya está sincronizado, no vuelve a
  pegarle a Pegasus) con fallback a traer en vivo por `id_hub` o
  `IdPaciente`, visor de adjuntos (PDF/imagen) y **historial de
  versiones** por orden.
- Reportes por profesional solicitante y por estado.
- Colección Postman con los tres niveles: Pegasus directo, proxy del
  backend, y las páginas del back office.

## Qué NO resuelve todavía (a propósito)

- No tiene autenticación propia (cualquiera que llegue al backend puede
  usarlo). Antes de exponerlo fuera de una red controlada hay que sumar
  algo (API key propia como mínimo).
- El back office es intencionalmente simple (server-side, sin JS de
  cliente más allá de los `<form>`) — prioriza tener la demo andando
  rápido sobre la prolijidad visual.
- Quedan supuestos sin confirmar todavía (ver sección "Supuestos a
  confirmar" más abajo): la forma exacta de la respuesta de
  `/pacientes/{idPaciente}/ordenes`, y el shape completo + tabla de
  estados de `/pacientes/{idPaciente}/turnos` y `/evoluciones` (la doc de
  estos dos vive en un panel con login propio, todavía no se pudo leer
  directo -- se modelaron a partir de la descripción en texto).

## Estructura del repo

```
src/
  config/env.ts                    Variables de entorno (Pegasus + Postgres)
  adapters/
    pegasus/
      pegasusTypes.ts               Tipos del JSON crudo de Pegasus (todos los endpoints)
      pegasusClient.ts              Cliente HTTP (fetch + Bearer token)
    padron/
      padronTypes.ts                Tipos de padron.patient / padron.related_person
      padronQueries.ts               Queries de búsqueda (solo lectura)
  fhir/
    types/r4.ts                     Subset de tipos FHIR R4 (incluye Appointment, Composition, Location)
    mappers/                        Pegasus -> FHIR (ver README original de cada mapper)
      appointment.ts                 Turno -> Appointment (+ Location de la sede)
      composition.ts                 Evolucion -> Composition
  persistence/
    db.ts                           Pool de Postgres (un solo host, schemas padron + fhir_repo)
    canonico.ts                      JSON.stringify con claves ordenadas (para detectar "sin cambios" en reprocesos)
    ordenMedicaRepo.ts               Upsert versionado, consultas, reportes, log de syncs
    turnoRepo.ts                     Idem para turnos (versionado por IdEstado)
    evolucionRepo.ts                 Idem para evoluciones (versionado por cambio de contenido)
  services/
    syncPorFecha.ts                  Job de sync por fecha (2.1)
    patientSearch.ts                 Búsqueda de paciente combinada padrón + Pegasus (2.2)
    estudios.ts                      Local-first / vivo + persistir (2.3, 2.4)
    turnos.ts                        Idem para turnos (requiere IdPaciente resuelto)
    evoluciones.ts                   Idem para evoluciones
  routes/
    ordenesMedicas.ts                API JSON (proxy crudo + FHIR) de órdenes médicas
    turnosEvoluciones.ts             API JSON (proxy crudo + FHIR) de turnos y evoluciones
    backOffice.ts                    Back office server-side (HTML)
  views/
    layout.ts                        Layout HTML + helpers (nav, badges, escape)
    bundleHelpers.ts                  Extrae Observations/DocumentReference de un Bundle
  index.ts                           Bootstrap del server
db/
  001-fhir-repo-schema.sql           Migración del schema fhir_repo (IF NOT EXISTS, seguro re-ejecutar)
  007-turnos-evoluciones.sql         Migración de turno_snapshot / evolucion_snapshot (mismo patrón que 001)
  dev-seed-padron.sql                Mock del schema padron, SOLO para desarrollo local
scripts/
  testWithMock.ts                    Prueba los mappers FHIR sin red
  mockPegasusServer.ts               Mock local de la API de Pegasus, SOLO para desarrollo
  migrate.ts                         Corre las migraciones de db/*.sql contra HEALTHCARE_DB_* (npm run migrate)
  reprocesarBundles.ts               Recalcula el fhir_bundle guardado de ordenes ya sincronizadas con un mapper viejo (npm run reprocesar-bundles)
  reprocesarTurnos.ts                Idem para turnos (npm run reprocesar-turnos)
  reprocesarEvoluciones.ts          Idem para evoluciones (npm run reprocesar-evoluciones)
  backfillAdjuntos.ts                Re-pide a Pegasus en vivo las ordenes viejas sin AdjuntosDetalle (npm run backfill-adjuntos)
postman/                             Colección + environment
```

## Subir esto a GitHub y de ahí a Replit

1. En github.com, crear un repositorio nuevo y vacío (sin README ni
   .gitignore — ya vienen en esta carpeta). Puede ser privado.
2. Descomprimir el `.zip` que te mandé en tu máquina.
3. En la página del repo recién creado, click en "uploading an existing
   file" (o el botón "Add file" → "Upload files"). Arrastrar ahí **el
   contenido** de la carpeta descomprimida (todo lo que está adentro, no
   la carpeta en sí) y confirmar el commit. GitHub respeta las subcarpetas
   al arrastrar.
4. En Replit: "Create App" → buscar la opción de importar desde GitHub
   (no el cuadro de prompt) y pegar la URL del repo.
5. Una vez importado, abrir el chat del Agent DENTRO de ese Repl (ya no la
   pantalla inicial de "creá una app") y pegar el contenido de
   `REPLIT_PROMPT.md` tal cual.

### Actualizar el código más adelante

Si no tenés el repo clonado con `git` en tu máquina (solo lo subiste
arrastrando archivos la vez pasada), para actualizarlo repetís el mismo
paso 3 de arriba: descomprimís el `.zip` nuevo y volvés a arrastrar su
contenido en la página del repo en GitHub — pisa los archivos que
cambiaron. Para que Replit tome esos cambios, el panel de Git del Repl no
siempre muestra un botón de "Pull" visible; es más confiable pedírselo
directamente al Agent por chat ("traé los cambios nuevos de
`origin/main`"), que tiene acceso a la terminal y puede hacer el
fetch/sync solo.

`.gitignore` ya excluye `node_modules`, `dist`, `.env` y `*.log` — no se
sube nada de eso, y las credenciales van como Secrets de Replit, nunca
como archivo en el repo.

## Cómo correr

### 1. Base de datos

Este backend usa la misma base Postgres "healthcare" (AWS RDS) donde ya
vive el schema `padron` — pero en un schema **propio y separado**,
`fhir_repo`, que no toca `padron`/`core`/`financial`/`public`/`temp`/
`terminology`/`vet`. Antes de usar el back office contra la base real,
con `HEALTHCARE_DB_*` ya configurado (`.env` o Secrets):

```bash
npm run migrate   # corre db/*.sql en orden (001...007) -- idempotente, seguro re-ejecutarlo
```

Si da error de permisos en `CREATE EXTENSION pgcrypto`, el usuario de la
conexión no tiene privilegio para crear extensiones en esa base — no es
un problema del código, hay que resolverlo del lado de la base (pedirle
al admin de la RDS que la cree, o que dé el privilegio).

### 1.b Reprocesar órdenes ya sincronizadas (después de un fix en un mapper)

El `fhir_bundle` de cada orden se calcula UNA VEZ, en el momento del
sync, y se guarda tal cual — no se vuelve a calcular en cada sync
siguiente si el estado (`IdEstado`) de la orden no cambió (ver
"versionado por estado" más abajo). Esto significa que si se corrige un
bug en algún mapper de `src/fhir/mappers/*` (por ejemplo, el fix del
`&nbsp;` en `observation.ts`), las órdenes que **ya estaban
sincronizadas antes del fix** se quedan con el bundle viejo — los
mappers nuevos solo se aplican a partir de la próxima vez que esa orden
cambie de estado.

Para corregir de una sola vez todas las órdenes ya guardadas, sin volver
a llamar a Pegasus y sin crear versiones nuevas en el historial (recalcula
el `fhir_bundle` a partir del `raw_pegasus` que ya está guardado):

```bash
npm run reprocesar-bundles
```

Es seguro correrlo las veces que haga falta — si una orden ya tiene el
bundle al día, no la toca. Conviene correrlo una vez después de cada
despliegue que incluya un cambio en `src/fhir/mappers/*`.

Mismo mecanismo para turnos y evoluciones (recalculan `fhir_resource` --
Appointment / Composition -- a partir del `raw_pegasus` ya guardado, sin
crear versión nueva):

```bash
npm run reprocesar-turnos
npm run reprocesar-evoluciones
```

**`npm run backfill-adjuntos`** (agregado 2026-12-18) es distinto a los de
arriba: para las órdenes sincronizadas ANTES de que Pegasus empezara a
mandar `AdjuntosDetalle`, no alcanza con recalcular a partir de lo ya
guardado (el campo simplemente no estaba) -- hay que volver a pedirle esa
orden puntual a Pegasus en vivo. Correrlo una vez después de este
despliegue; es seguro re-ejecutarlo (no hace nada si ya no quedan
candidatas). Ver `backfillAdjuntosDetalle()` en `ordenMedicaRepo.ts` para
el detalle completo de por qué hace falta.

```bash
npm run backfill-adjuntos
```

Para desarrollo local sin tocar la base real, `db/dev-seed-padron.sql`
crea un schema `padron` de juguete con la misma forma (columnas) que el
real, con un par de filas ficticias.

### 2. Backend

```bash
npm install
cp .env.example .env     # completar PEGASUS_TOKEN y HEALTHCARE_DB_*
npm run dev               # server con reload en http://localhost:3000
```

Sin tocar la red ni la base, para validar solo los mappers FHIR:

```bash
npx tsx scripts/testWithMock.ts
```

Para probar el flujo completo sin credenciales reales (mock de Pegasus +
Postgres local):

```bash
npx tsx scripts/mockPegasusServer.ts &     # mock de Pegasus en :4001
psql -f db/dev-seed-padron.sql             # contra tu Postgres local
# .env apuntando PEGASUS_BASE_URL a http://localhost:4001 y HEALTHCARE_DB_* a tu Postgres local
npm run migrate
npm run dev
# abrir http://localhost:3000/back-office
```

## Endpoints

### API JSON (`/api/*`)

| Método | Path | Qué hace |
|---|---|---|
| GET | `/health` | Chequeo simple |
| GET | `/api/pegasus/ordenesmedicas?id_hub=...` | Proxy crudo del listado por id_hub (solo cobertura OSPAN) |
| GET | `/api/pegasus/ordenesmedicas/:id?id_hub=...` | Proxy crudo del detalle |
| GET | `/api/pegasus/ordenesmedicas/porfecha?desde=...` | Proxy crudo por fecha (**todas** las coberturas, máx. 31 días) |
| GET | `/api/pegasus/ordenesmedicas/pacientes?documento_tutor=...` | Proxy crudo, mascotas de un tutor (incluye no-OSPAN) |
| GET | `/api/pegasus/ordenesmedicas/pacientes/:idPaciente/ordenes` | Proxy crudo, historial completo de un paciente puntual |
| GET | `/api/fhir/ordenesmedicas?id_hub=...` | Igual que el listado por id_hub, como Bundle FHIR |
| GET | `/api/fhir/ordenesmedicas/:id?id_hub=...` | Igual que el detalle, como Bundle FHIR |
| GET | `/api/pegasus/pacientes/:idPaciente/turnos` | Proxy crudo de turnos del paciente (namespace propio, no es `/ordenesmedicas/*`) |
| GET | `/api/pegasus/pacientes/:idPaciente/evoluciones?tipo=...` | Proxy crudo de evoluciones (`tipo` opcional acota a un `TipoNombre`) |
| GET | `/api/fhir/pacientes/:idPaciente/turnos` | Turnos como Bundle FHIR (un `Appointment` por turno) |
| GET | `/api/fhir/pacientes/:idPaciente/evoluciones?tipo=...` | Evoluciones como Bundle FHIR (un `Composition` por evolución) |

Los errores de Pegasus (401/403/404/etc.) se devuelven tal cual, con el
mismo código HTTP — incluido el 404 que, según la doc, puede significar
"la orden no existe" **o** "existe pero fuera de alcance". Pegasus no
distingue esos dos casos a propósito, así que este backend tampoco.

### Back office (`/back-office/*`, HTML)

| Path | Punto del pedido | Qué hace |
|---|---|---|
| `/back-office` | — | Inicio, navegación |
| `/back-office/sync` (GET form, POST acción) | **2.1** | Sincroniza por fecha (`/porfecha`) y persiste versionado |
| `/back-office/pacientes?documento=\|id_hub=\|nombre=` | **2.2** | Busca paciente cruzando padrón + Pegasus |
| `/back-office/estudios?id_hub=\|id_paciente=\|tutor_documento=[&fresh=1]` | **2.3, 2.4, 2.5** | Ficha de estudios: órdenes, turnos y evoluciones -- local-first, o en vivo + persistir; adjuntos con link/preview (`UrlConToken` si está); historial de versiones. Si solo vino `id_hub`, el `IdPaciente` para turnos/evoluciones se resuelve de la primera orden ya sincronizada |
| `/back-office/ordenes/:id[?fresh=1]` | **2.3, 2.4** | Una orden puntual por `IdOrdenMedica` (local-first, o en vivo vía `GET /ordenesmedicas/{id}` + persistir) |
| `/back-office/reportes?desde=&hasta=` | **2.6** | Órdenes por profesional y por estado |
| `/back-office/reportes/profesional?medico=&desde=&hasta=` | **2.6** | Detalle de las órdenes de un profesional, con links "Ver paciente" (`/back-office/estudios`, por `id_hub` o `id_paciente` según tenga) y "Ver orden" (`/back-office/ordenes/:id`) |
| `/back-office/adjuntos/proxy?url=...` | **2.5** | Proxy interno (agregado 2026-12-18): pide un adjunto a Pegasus con el header `Authorization: Bearer <token>` y lo retransmite -- ver advertencia de "Adjuntos" más abajo. Solo acepta URLs bajo el host de `PEGASUS_BASE_URL`, nunca un host externo. |

## Persistencia versionada por estado (2.4)

Todo lo que se sincroniza (por fecha, o al ver la ficha de un paciente en
vivo) se guarda en `fhir_repo.orden_medica_snapshot`: **append-only**, una
fila nueva por cada `IdOrdenMedica` la primera vez que se ve, y otra fila
nueva cada vez que cambia `IdEstado` desde la última versión guardada. Si
sincronizás dos veces seguidas y nada cambió, no se inserta nada de
nuevo (evita historial ruidoso).

La vista `fhir_repo.orden_medica_actual` (`DISTINCT ON` por la versión más
alta) es la que usan la ficha de estudios y los reportes — siempre
"último estado conocido". El historial completo de una orden puntual se
ve con el `<details>` "Historial de estados" en la ficha.

`fhir_repo.sync_run` loguea cada corrida (manual desde el back office, o
la que dispare un cron/scheduled task más adelante): tipo, parámetros,
cuántas órdenes trajo Pegasus, cuántas versiones nuevas, si terminó ok o
con error.

**Turnos y evoluciones (2026-12-17)** siguen el mismo patrón, en sus
propias tablas (`fhir_repo.turno_snapshot` / `evolucion_snapshot`, vistas
`turno_actual` / `evolucion_actual` -- ver `db/007-turnos-evoluciones.sql`):

- **Turnos**: versionado por `IdEstado` (Confirmado/Cancelado/Realizado/
  etc.), igual criterio que órdenes médicas.
- **Evoluciones**: NO tienen un `IdEstado` propio -- se versiona por
  **cambio de contenido** (compara el `raw_pegasus` completo contra la
  última versión guardada), por si Pegasus llega a permitir corregir una
  evolución ya cargada. En la práctica, si nunca se edita, nunca inserta
  una segunda versión.
- El `fhir_resource` guardado en cada fila (un `Appointment` o un
  `Composition`, no un Bundle -- cada turno/evolución es un único recurso
  FHIR, a diferencia de una orden médica que genera varios) es un dato
  **derivado**, igual que `fhir_bundle` en órdenes médicas: se recalcula
  con `npm run reprocesar-turnos` / `reprocesar-evoluciones` después de un
  cambio en `appointment.ts` / `composition.ts`, sin tocar `version` ni el
  historial.

## Búsqueda de paciente (2.2) y ficha de estudios (2.3)

La búsqueda por documento del tutor consulta **en paralelo** el padrón
OSPAN (`padron.related_person.documento` / `.dni`) y Pegasus
(`/ordenesmedicas/pacientes`), y cruza los resultados por `id_hub`. Si
Pegasus no responde (token vencido, red), la búsqueda sigue con lo que
haya en el padrón y lo avisa en pantalla — no rompe la búsqueda entera
por eso.

Una vez elegido el paciente, la ficha de estudios:

1. Si tiene `id_hub` (o `IdPaciente`) y ya hay algo sincronizado
   localmente, muestra **solo eso** (no vuelve a pegarle a Pegasus).
2. Si no hay nada local, va a buscar en vivo — por `id_hub` si es una
   mascota OSPAN, o por `IdPaciente` si no lo es (única vía documentada
   para su historial) — y **persiste todo antes de mostrarlo**.
3. El link "forzar traer en vivo de Pegasus" fuerza el paso 2 aunque ya
   haya datos locales, por si se quiere refrescar a mano.
4. Turnos y evoluciones del mismo paciente se muestran debajo, con el
   mismo criterio local-first/vivo -- ver `services/turnos.ts` y
   `services/evoluciones.ts`. Como esos dos endpoints de Pegasus solo
   aceptan `IdPaciente` (nunca `id_hub`), si la ficha se abrió solo con
   `id_hub` el `IdPaciente` se resuelve de la primera orden médica ya
   sincronizada; si la mascota no tiene ninguna orden todavía, no hay
   forma de resolverlo y la ficha lo avisa en vez de fallar.

## Adjuntos (2.5): `Adjuntos` (sin token) vs. `AdjuntosDetalle` (con token)

Hasta 2026-12-17, la única vía era `Adjuntos` (`string[]`): URLs directas
al repositorio, **sin token** — cualquiera que tenga la URL accede al
estudio, para siempre, sin registro. La doc de Pegasus pide
explícitamente no publicarlas, no mandarlas por mail y no guardarlas en
logs.

Desde esa fecha cada orden trae además `AdjuntosDetalle`: los mismos
archivos, identificados (`Nombre`) y con `UrlConToken`. El mapper
(`documentReference.ts`) prioriza `AdjuntosDetalle`/`UrlConToken` siempre
que la orden lo traiga, y cae al `Adjuntos` viejo (sin token) solo si una
orden no lo tiene todavía.

**Importante (confirmado 2026-12-18 contra producción, corrigiendo lo que
se había asumido al principio):** `UrlConToken`, a pesar del nombre, **no**
es un link ya autenticado que se pueda poner directo en un `href`/`src`
del navegador — es un endpoint más de la API de Pegasus (mismo host que
`PEGASUS_BASE_URL`, sin token en la query string) que exige el mismo
header `Authorization: Bearer <token>` que el resto de la API. Abrirlo
directo da `401 Falta el header 'Authorization: Bearer <token>'.`. Por
eso el back office **nunca** linkea esta URL directo: la ficha de
estudios arma el link hacia `/back-office/adjuntos/proxy?url=...` (ver
tabla de rutas arriba), que lo pide server-side con el token y retransmite
el binario tal cual — el `Adjuntos` viejo (otro host, sin auth) sigue
yendo directo, sin pasar por el proxy, como siempre.

Las órdenes que ya estaban sincronizadas ANTES de este cambio no tienen
`AdjuntosDetalle` en su `raw_pegasus` guardado (el campo no existía
todavía cuando se sincronizaron) y un sync normal no las vuelve a tocar
si su `IdEstado` no cambió — hace falta `npm run backfill-adjuntos` una
vez para traerles el campo nuevo (ver sección de scripts arriba).

## Mapeo Pegasus → FHIR R4

| Pegasus | Recurso FHIR | Notas |
|---|---|---|
| Mascota (`IdHub`, `IdPaciente`, `PacienteNombre`, `EspecieNombre`, `RazaNombre`, `PacienteFechaNac`) | **Patient** | `IdHub` es el `identifier` oficial. Especie/raza van en la extensión estándar `patient-animal`. |
| Tutor (`IdTutor`, `TutorNombre`, `TutorDocumento`) | **RelatedPerson** | Vinculado al Patient. |
| Médico solicitante | **Practitioner** | Referenciado desde `ServiceRequest.requester`. |
| Profesional que realiza (por ítem) | **Practitioner** | Referenciado desde `Observation.performer`. |
| Sucursal | **Organization** | Referenciada desde `ServiceRequest.locationReference`. |
| Cobertura | **Organization** (financiador) + **Coverage** | Ya no siempre es OSPAN: `/porfecha` trae todas las coberturas. |
| Orden médica, cabecera | **ServiceRequest** | `IdEstado` -> `status` FHIR + extensión `estado-origen-pegasus` sin pérdida (ver tabla de estados). |
| Ítem de la orden | **Observation** | `status` sale de `Realizada`. Sin valor cargado -> `dataAbsentReason`. |
| Informe / resultados | **DiagnosticReport** | Distingue "Realizada" (3) de "Realizada, informe pendiente" (5). |
| Adjuntos | **DocumentReference** | Ver advertencia de arriba. |
| `Importe` / `ImporteTotal` | *(no mapeado)* | Pegasus devuelve 0 en todos los casos por ahora. |
| Turno (`IdTurno`, `FechaHora`, `IdEstado`, sede, especialidad, profesional) | **Appointment** | `status` sale de adivinar por texto de `EstadoNombre` (no hay tabla de códigos confirmada todavía) + extensión `estado-origen-pegasus` sin pérdida, mismo criterio que `ServiceRequest`. Participantes: Patient, Practitioner (profesional), Location (sede). |
| Sede del turno | **Location** | A diferencia de la Sucursal de órdenes (Organization), acá se modela como Location -- un lugar físico, no una organización. |
| Evolución (`EvolucionRaw`, `EvolucionTexto`, `TipoNombre`) | **Composition** | El HTML de `EvolucionRaw` va tal cual en la `Narrative` de la sección (mismo criterio de confianza que `EvoOrdenMedica`). `TipoNombre` viaja en `Composition.type` -- incluye notas internas del personal, no solo evoluciones clínicas sobre la mascota (ver nota en pegasusTypes.ts). |

### Estados de la orden (`IdEstado`) → `ServiceRequest.status`

| Código | Pegasus | FHIR `status` |
|---|---|---|
| 1 | Pendiente de realización | `active` |
| 2 | Cancelada por tutor | `revoked` |
| 3 | Realizada | `completed` |
| 4 | Cancelada por médico | `revoked` |
| 5 | Realizada, informe pendiente | `completed` (matiz en `DiagnosticReport.status = partial`) |
| 6 | Autorizado por el tutor | `active` |
| 7 | Duplicado | `entered-in-error` |

## Padrón OSPAN/OMINT (schema `padron`)

Este backend **solo lee** de `padron.patient` y `padron.related_person`
(join por `patient.related_person_id`). Nunca escribe ni migra nada ahí.

### `id_hub` del padrón (confirmado)

`patient.identificador_ospan` **no** es el `id_hub` que usa Pegasus —
es un identificador propio de OSPAN (nro de carnet/membresía), sin
relación con Pegasus. El `id_hub` real, confirmado por Marcelo
(2026-08-31), se **calcula** a partir del uuid `patient.id`:

```sql
'pet_' || LEFT(REPLACE(id::text, '-', ''), 15)
```

(la misma fórmula existe para el tutor sobre `related_person.id`, con
prefijo `tut_`, pero no se usa en ningún lado por ahora — Pegasus
identifica al tutor por documento, no por un id calculado). No es una
columna real de `padron.patient`: `padronQueries.ts` la agrega como
columna calculada `id_hub` en cada query. Ojo de performance: al ser una
expresión sobre el uuid y no una columna indexada, cada búsqueda por
`id_hub` hace seq scan sobre `padron.patient`; para un padrón chico/medio
no debería notarse en un back office de uso manual, y si llega a pesar la
solución es cachear el mapeo `id_hub -> patient.id` en una tabla propia
dentro de `fhir_repo` (nunca tocar el schema `padron`, que es de solo
lectura para este backend).

### Supuestos a confirmar

- **Forma de la respuesta de `GET /pacientes/{idPaciente}/ordenes`.** La
  doc no muestra el JSON completo (solo dice "los mismos campos que en
  el listado"). Se modeló igual que `/porfecha` (`{ cantidad, ordenes[] }`)
  por consistencia — hay que confirmarlo contra una respuesta real y
  ajustar `PegasusOrdenesPorPacienteResponse` si hace falta.
- **Shape completo y tabla de estados de Turnos y Evoluciones
  (2026-12-17).** La doc de estos dos endpoints vive en un panel con
  login propio de Marcelo (`https://api-panda.aplicacionmedica.site`),
  todavía no se pudo leer directo. `PegasusTurno` / `PegasusEvolucion`
  (ver `pegasusTypes.ts`) se modelaron a partir de la descripción en
  texto, con los mismos nombres de campo que el resto de la API
  (PascalCase, `Id<Entidad>`/`<Entidad>Nombre`) — **a confirmar contra una
  respuesta real** la primera vez que se use contra Pegasus de verdad, en
  especial: la tabla completa de códigos de `IdEstado` de un turno (hoy
  `appointment.ts` *adivina* el `Appointment.status` por texto de
  `EstadoNombre`, no por código — ver `adivinarStatus`), y si
  `AgendaNombre`/`IdAgenda` es un campo real o se infirió de más.
- **Qué `TipoNombre` son notas internas vs. clínicas, en Evoluciones.**
  No hay un enum confirmado todavía — el back office muestra todas con su
  `TipoNombre` visible en vez de intentar adivinar cuáles ocultar.

`HEALTHCARE_DB_NAME` es `ospan` (confirmado por Marcelo vía las
propiedades de conexión de pgAdmin).

## Pensado para sumar otros HIS

`src/adapters/<sistema>/` sigue siendo el punto de extensión: cada HIS
(Pegasus hoy; ThingSoft, HUBSPOT, HUMAND después) tiene su propio cliente
+ tipos crudos, mapeando a los mismos recursos FHIR. El schema `fhir_repo`
ya tiene `source_system` en cada fila para poder convivir con más de un
origen sin pisarse.

## Próximos pasos sugeridos

1. Confirmar los dos supuestos de la sección de arriba contra datos
   reales, y el nombre de la base.
2. Probar la conexión a la RDS real desde donde vaya a correr esto de
   verdad (no se pudo desde este entorno de desarrollo).
3. Auth propia del backend (API key por header) antes de exponerlo fuera
   de una red controlada.
4. Convertir el sync manual (botón) en un scheduled job diario.
5. Sumar el segundo adapter (ThingSoft) reusando el mismo modelo.
