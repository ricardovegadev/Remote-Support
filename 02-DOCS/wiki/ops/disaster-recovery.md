# Disaster Recovery & Automated Backup Runbook

> **Owner:** Operaciones / SRE · Remote Support 365  
> **Última actualización:** 2026-12-02

## 1. Objetivos de Recuperación (RPO / RTO)

| Métrica | Objetivo | Mecanismo Principal |
|---|---|---|
| **RPO (Recovery Point Objective)** | **24 horas** (o minutos con Supabase PITR en plan Pro+) | Workflow diario `.github/workflows/supabase-backup.yml` (`04:00 UTC`) |
| **RTO (Recovery Time Objective)** | **30 minutos** | Restauración de dump custom (`pg_restore`) + verificación de salud `/api/health` |
| **Retención de artefactos** | **30 días** | Artefactos cifrados en GitHub Actions (`rs365-supabase-backup-<UTC>`) |
| **Integridad** | **SHA-256 + `pg_restore --list`** | Verificado automáticamente antes de registrar en `public.backup_runs` |

## 2. Arquitectura del Respaldo Automatizado

1. **Disparador:** Cron diario a las `04:00 UTC` (`0 4 * * *`) más ejecución manual `workflow_dispatch`.
2. **Extracción:** `pg_dump --format=custom --no-owner --no-privileges` sobre `SUPABASE_DB_URL`.
3. **Verificación automática:**
   - `pg_restore --list <archivo.dump>` valida la tabla de contenidos del archivo binario.
   - `sha256sum <archivo.dump>` genera el hash criptográfico de integridad.
4. **Registro operativo:** Inserción vía PostgREST (`service_role`) en `public.backup_runs` (migración `supabase/migrations/20261202000000_backup_runs_registry.sql`), visible solo para `owner`/`admin` en `/admin` -> **Telemetría en Vivo** (`GET /api/admin/backups/status`).

## 3. Verificación de Integridad SHA-256

Antes de restaurar cualquier respaldo descargado de GitHub Actions:

```bash
sha256sum -c rs365-supabase-YYYYMMDDTHHMMSSZ.dump.sha256
```

El comando debe devolver `OK`. Compara además el hash con el campo `sha256_checksum` registrado en `/admin` -> **Telemetría en Vivo**. Si no coincide, **aborta la restauración** y usa el respaldo inmediato anterior.

## 4. Procedimiento de Restauración (`pg_restore`)

1. **Congelar tráfico de escritura** (opcional en incidente severo): activar modo mantenimiento o escalar Cloud Run temporalmente para evitar escrituras concurrentes.
2. **Validar archivo de respaldo:**
   ```bash
   sha256sum -c rs365-supabase-<TIMESTAMP>.dump.sha256
   pg_restore --list rs365-supabase-<TIMESTAMP>.dump | head -n 40
   ```
3. **Restaurar primero en entorno Staging / rama de prueba** (recomendado):
   ```bash
   pg_restore \
     --clean \
     --if-exists \
     --no-owner \
     --no-privileges \
     --dbname="$TARGET_SUPABASE_DB_URL" \
     rs365-supabase-<TIMESTAMP>.dump
   ```
4. **Verificación post-restauración (Checklist RTO <= 30m):**
   - Confirmar conteos en `GET /api/admin/telemetry` (`tickets`, `organization_members`, `technician_payouts`, `behavioral_events`).
   - Ejecutar `scripts/verify-rls-isolation.sql` para validar que las políticas RLS siguen activas.
   - Confirmar `GET /api/health` responde `{"ok":true}`.

## 5. Política Obligatoria Previa a `platform-reset`

Antes de ejecutar `POST /api/admin/platform-reset` (operación destructiva de reinicio operativo):

1. Disparar manualmente el workflow **Automated Supabase Backup** (`workflow_dispatch`) en GitHub Actions.
2. Verificar en `/admin` -> **Telemetría en Vivo** que el último respaldo aparezca como `verified` con fecha del día y checksum SHA-256 válido.
3. Solo tras confirmar el snapshot previo se autoriza ejecutar `platform-reset`.

## 6. Simulacros de Recuperación

- Ejecutar al menos **1 simulacro trimestral** restaurando el último `.dump` en una base de datos de pruebas y midiendo el tiempo real contra el RTO de 30 minutos.
