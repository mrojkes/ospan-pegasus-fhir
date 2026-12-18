-- Turnos y Evoluciones de Pegasus (endpoints nuevos, 2026-12-17):
-- GET /api/pacientes/{idPaciente}/turnos
-- GET /api/pacientes/{idPaciente}/evoluciones
--
-- Mismo patron que 001-fhir-repo-schema.sql (orden_medica_snapshot):
-- append-only, una fila por cada version que vemos de cada turno/
-- evolucion, vista "_actual" con la ultima version de cada uno. Todo con
-- IF NOT EXISTS / CREATE OR REPLACE -- seguro re-ejecutarlo.

CREATE SCHEMA IF NOT EXISTS fhir_repo;

-- Una fila por cada cambio de estado que vemos de un turno (Confirmado,
-- Cancelado, Realizado, etc. -- tabla de estados propia de Pegasus,
-- todavia no confirmada del todo, ver pegasusTypes.ts). Versionado por
-- id_estado, igual criterio que orden_medica_snapshot.
CREATE TABLE IF NOT EXISTS fhir_repo.turno_snapshot (
  id bigserial PRIMARY KEY,
  source_system varchar(50) NOT NULL DEFAULT 'pegasus-panda',
  id_turno bigint NOT NULL,
  version int NOT NULL,
  id_hub varchar(100),
  id_paciente bigint,
  paciente_nombre varchar(255),
  id_tutor bigint,
  tutor_documento varchar(50),
  id_estado smallint NOT NULL,
  estado_nombre varchar(100) NOT NULL,
  id_agenda bigint,
  agenda_nombre varchar(255),
  id_sede bigint,
  sede_nombre varchar(255),
  id_especialidad bigint,
  especialidad_nombre varchar(255),
  id_profesional bigint,
  profesional_nombre varchar(255),
  fecha_hora timestamptz,
  fhir_resource jsonb NOT NULL, -- Appointment (recurso unico, no Bundle -- ver turnoRepo.ts)
  raw_pegasus jsonb NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_system, id_turno, version)
);

CREATE INDEX IF NOT EXISTS idx_turno_id ON fhir_repo.turno_snapshot (source_system, id_turno);
CREATE INDEX IF NOT EXISTS idx_turno_id_hub ON fhir_repo.turno_snapshot (id_hub);
CREATE INDEX IF NOT EXISTS idx_turno_id_paciente ON fhir_repo.turno_snapshot (id_paciente);
CREATE INDEX IF NOT EXISTS idx_turno_estado ON fhir_repo.turno_snapshot (id_estado);
CREATE INDEX IF NOT EXISTS idx_turno_fecha_hora ON fhir_repo.turno_snapshot (fecha_hora);

CREATE OR REPLACE VIEW fhir_repo.turno_actual AS
SELECT DISTINCT ON (source_system, id_turno) *
FROM fhir_repo.turno_snapshot
ORDER BY source_system, id_turno, version DESC;

-- Evoluciones (historia clinica en texto libre). No tienen un "estado"
-- propio como las ordenes/turnos -- se versiona por cambio de CONTENIDO
-- (EvolucionRaw/EvolucionTexto/TipoNombre), por si Pegasus permite editar
-- una evolucion ya cargada (ver evolucionRepo.ts).
CREATE TABLE IF NOT EXISTS fhir_repo.evolucion_snapshot (
  id bigserial PRIMARY KEY,
  source_system varchar(50) NOT NULL DEFAULT 'pegasus-panda',
  id_evolucion bigint NOT NULL,
  version int NOT NULL,
  id_hub varchar(100),
  id_paciente bigint,
  paciente_nombre varchar(255),
  id_tipo bigint,
  tipo_nombre varchar(255) NOT NULL,
  id_profesional bigint,
  profesional_nombre varchar(255),
  fecha timestamptz,
  fhir_resource jsonb NOT NULL, -- Composition (recurso unico, no Bundle)
  raw_pegasus jsonb NOT NULL,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_system, id_evolucion, version)
);

CREATE INDEX IF NOT EXISTS idx_evolucion_id ON fhir_repo.evolucion_snapshot (source_system, id_evolucion);
CREATE INDEX IF NOT EXISTS idx_evolucion_id_hub ON fhir_repo.evolucion_snapshot (id_hub);
CREATE INDEX IF NOT EXISTS idx_evolucion_id_paciente ON fhir_repo.evolucion_snapshot (id_paciente);
CREATE INDEX IF NOT EXISTS idx_evolucion_tipo ON fhir_repo.evolucion_snapshot (tipo_nombre);
CREATE INDEX IF NOT EXISTS idx_evolucion_fecha ON fhir_repo.evolucion_snapshot (fecha);

CREATE OR REPLACE VIEW fhir_repo.evolucion_actual AS
SELECT DISTINCT ON (source_system, id_evolucion) *
FROM fhir_repo.evolucion_snapshot
ORDER BY source_system, id_evolucion, version DESC;
