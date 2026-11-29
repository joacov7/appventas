-- LIMPIEZA CONTROLADA DE CAPTACIÓN.
-- 1) Ejecutar primero scripts/captacion-reset-preview.sql y revisar los resultados.
-- 2) Esta operación respalda las dos tablas y luego las vacía en UNA transacción.
-- 3) Para habilitarla, descomentá la línea SET LOCAL de abajo.
BEGIN;

-- SET LOCAL app.confirm_captacion_reset = 'CONFIRMAR_LIMPIEZA_CAPTACION';

DO $$
DECLARE
  esquema TEXT := current_schema();
  prospectos_antes BIGINT;
  interacciones_antes BIGINT;
  prospectos_backup BIGINT;
  interacciones_backup BIGINT;
BEGIN
  IF current_setting('app.confirm_captacion_reset', true)
       IS DISTINCT FROM 'CONFIRMAR_LIMPIEZA_CAPTACION' THEN
    RAISE EXCEPTION 'Limpieza cancelada: falta habilitar la confirmación explícita en este script';
  END IF;

  IF to_regclass(format('%I.prospectos', esquema)) IS NULL
     OR to_regclass(format('%I.prospecto_interacciones', esquema)) IS NULL THEN
    RAISE EXCEPTION 'No se encontraron las tablas esperadas en el esquema actual (%)', esquema;
  END IF;

  -- Bloquea escrituras concurrentes mientras se toma la copia y se limpia.
  EXECUTE format('LOCK TABLE %I.prospectos, %I.prospecto_interacciones IN ACCESS EXCLUSIVE MODE', esquema, esquema);
  EXECUTE format('SELECT COUNT(*) FROM %I.prospectos', esquema) INTO prospectos_antes;
  EXECUTE format('SELECT COUNT(*) FROM %I.prospecto_interacciones', esquema) INTO interacciones_antes;

  IF to_regclass(format('%I.prospectos_backup_pre_limpieza_captacion', esquema)) IS NOT NULL
     OR to_regclass(format('%I.prospecto_interacciones_backup_pre_limpieza_captacion', esquema)) IS NOT NULL THEN
    RAISE EXCEPTION 'Ya existe un respaldo con el nombre previsto. No se sobrescribe; revisar antes de continuar.';
  END IF;

  EXECUTE format(
    'CREATE TABLE %I.prospectos_backup_pre_limpieza_captacion AS TABLE %I.prospectos',
    esquema, esquema
  );
  EXECUTE format(
    'CREATE TABLE %I.prospecto_interacciones_backup_pre_limpieza_captacion AS TABLE %I.prospecto_interacciones',
    esquema, esquema
  );

  EXECUTE format('SELECT COUNT(*) FROM %I.prospectos_backup_pre_limpieza_captacion', esquema)
    INTO prospectos_backup;
  EXECUTE format('SELECT COUNT(*) FROM %I.prospecto_interacciones_backup_pre_limpieza_captacion', esquema)
    INTO interacciones_backup;

  IF prospectos_backup <> prospectos_antes OR interacciones_backup <> interacciones_antes THEN
    RAISE EXCEPTION 'El respaldo no coincide con los datos originales. Se revierte todo.';
  END IF;

  EXECUTE format('DELETE FROM %I.prospecto_interacciones', esquema);
  EXECUTE format('DELETE FROM %I.prospectos', esquema);

  RAISE NOTICE 'Respaldo creado. Prospectos: %, interacciones: %. Tablas de respaldo: prospectos_backup_pre_limpieza_captacion y prospecto_interacciones_backup_pre_limpieza_captacion',
    prospectos_backup, interacciones_backup;
END $$;

COMMIT;

-- Esta limpieza NO modifica mayorista_solicitudes, whatsapp_mensajes,
-- campañas, configuración ni ninguna otra tabla.
