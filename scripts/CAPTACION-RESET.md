# Reinicio controlado de Captación

Estos scripts están pensados para limpiar únicamente los datos de prueba de Captación. No se ejecutan automáticamente ni forman parte del despliegue.

## Orden obligatorio

1. Ejecutar `captacion-reset-preview.sql` en la base correcta.
2. Verificar `current_database()`, `current_schema()`, cantidades, estados y muestra de prospectos.
3. Si aparece información comercial que deba conservarse, detenerse y no ejecutar la limpieza.
4. Si se confirma que todo es prueba, abrir `captacion-reset-apply.sql` y descomentar la línea:
   `SET LOCAL app.confirm_captacion_reset = 'CONFIRMAR_LIMPIEZA_CAPTACION';`
5. Ejecutar el script completo en una sola sesión SQL.

## Qué hace la limpieza

- Bloquea temporalmente escrituras sobre las dos tablas.
- Crea copias de datos en `prospectos_backup_pre_limpieza_captacion` y `prospecto_interacciones_backup_pre_limpieza_captacion`.
- Comprueba que las cantidades copiadas coincidan.
- Borra interacciones y luego prospectos, dentro de la misma transacción.
- Si falla una comprobación, PostgreSQL revierte la transacción.

## Qué no toca

No modifica `mayorista_solicitudes`, `whatsapp_mensajes`, campañas, configuración, usuarios ni otras tablas.

## Importante

Las tablas de respaldo quedan en la misma base. Esto permite recuperar los datos, pero no reemplaza un backup externo de la base completa. Antes de ejecutar en producción, realizar también el backup habitual del proveedor de PostgreSQL. No ejecutar dos veces: el script se detiene si ya existen las tablas de respaldo.
