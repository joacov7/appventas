-- PREVISUALIZACIÓN: no modifica datos.
-- Ejecutar en la misma base donde está desplegado AppVentas.
SELECT current_database() AS base, current_schema() AS esquema_actual;

SELECT
  (SELECT COUNT(*) FROM prospectos) AS prospectos,
  (SELECT COUNT(*) FROM prospecto_interacciones) AS interacciones,
  (SELECT COUNT(*) FROM prospecto_interacciones h
     LEFT JOIN prospectos p ON p.id = h.prospecto_id
     WHERE p.id IS NULL) AS interacciones_sin_prospecto;

SELECT estado, COUNT(*) AS cantidad
FROM prospectos
GROUP BY estado
ORDER BY cantidad DESC;

-- Muestra acotada para verificar que sean datos de prueba.
SELECT id, nombre, rubro, provincia, creado_en
FROM prospectos
ORDER BY creado_en DESC NULLS LAST
LIMIT 20;

-- No incluye mayorista_solicitudes ni mensajes de WhatsApp: no se limpian.
