# Grand Market — PostgreSQL 18.4 Operations, Backup & Restore Guide

## 1. Database Connection & Prerequisites

- **Engine:** PostgreSQL 18.4 (`localhost:5432`)
- **Database:** `grand_market`
- **App Role:** `grand_market_app` (non-superuser with `CREATEDB` for Prisma shadow DB during local migrations)
- **CLI Path on Windows:** `C:\Program Files\PostgreSQL\18\bin\`

Always verify connectivity before running migrations:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_isready.exe" -h localhost -p 5432
```

## 2. Running Prisma Migrations Safely

1. Ensure `apps/api/.env` contains a valid `DATABASE_URL` (copied from `apps/api/.env.example`, never committed).
2. Validate schema and generate Prisma client:
   ```powershell
   npm run prisma:validate --workspace=@grand-market/api
   npm run prisma:generate --workspace=@grand-market/api
   ```
3. Apply migrations in development:
   ```powershell
   npm run prisma:migrate --workspace=@grand-market/api
   ```
4. Apply idempotent reference seed:
   ```powershell
   npm run prisma:seed --workspace=@grand-market/api
   ```
   In production deployments, use `npx prisma migrate deploy` (never `migrate dev`).

## 3. Backup Procedures (`pg_dump`)

### Recommended Custom-Format Compressed Backup

Run before major migrations, bulk price imports, or daily store closing:

```powershell
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
New-Item -ItemType Directory -Force -Path "C:\Backups\GrandMarket" | Out-Null
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" `
  -h localhost -p 5432 -U grand_market_app -d grand_market `
  -F c -Z 9 -f "C:\Backups\GrandMarket\grand_market_$timestamp.dump"
```

- `-F c`: PostgreSQL custom archive format (supports selective table restore via `pg_restore`).
- `-Z 9`: Maximum compression.
- Store off-machine / cloud backups encrypted outside the project repository.

### Plain SQL Backup (Human-Readable)

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" `
  -h localhost -p 5432 -U grand_market_app -d grand_market `
  --clean --if-exists -f "C:\Backups\GrandMarket\grand_market_latest.sql"
```

## 4. Restore Procedures (`pg_restore`)

### Restoring to a Clean Recovery Database (Safest)

1. Create a fresh target database (`grand_market_restore`) owned by `grand_market_app`.
2. Restore the archive:
   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" `
     -h localhost -p 5432 -U grand_market_app -d grand_market_restore `
     --no-owner --role=grand_market_app "C:\Backups\GrandMarket\grand_market_YYYYMMDD_HHMMSS.dump"
   ```
3. Verify row counts on critical tables (`users`, `products`, `product_batches`, `online_orders`, `pos_sales`, `inventory_movements`).

### Restoring Directly Over Existing Database (Maintenance Window Only)

1. Stop `apps/api` so no active transactions or Prisma pools hold locks.
2. Take a safety snapshot backup of the current state first.
3. Run `pg_restore` with `--clean --if-exists`:
   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" `
     -h localhost -p 5432 -U grand_market_app -d grand_market `
     --clean --if-exists --no-owner "C:\Backups\GrandMarket\grand_market_YYYYMMDD_HHMMSS.dump"
   ```

## 5. Production Backup Cadence Recommendation

- **Automated Daily Full Backup** at store close (e.g., 11:30 PM IST via Windows Task Scheduler / cron).
- **Pre-Migration Mandatory Snapshot** before any Prisma schema change.
- **Monthly Restore Drill** into a test database to verify backup integrity.
