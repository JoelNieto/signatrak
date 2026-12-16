# Cambios

Los cambios de la API, del más reciente al más antiguo. Agregar un endpoint, un campo opcional, un campo en una respuesta o un tipo de evento no rompe nada: ignora los campos que no conozcas. Un cambio que rompa la compatibilidad saldrá como `/v2`, y `/v1` seguirá funcionando 12 meses, con los encabezados `Deprecation` y `Sunset` en cada respuesta.

## 2026-12-16 · v1

Primera versión de la API pública.

- Claves de API de prueba (`stk_test_`) y de producción (`stk_live_`), con permisos y un remitente por clave. Se crean en **Organización > Desarrolladores**.
- `GET /v1/me` para comprobar la clave.
- Plantillas: `GET /v1/templates` y `GET /v1/templates/{id}`, solo las compartidas.
- Sobres: crear desde una plantilla (y enviar en la misma llamada), listar con filtros y `metadata`, ver, editar y eliminar borradores, enviar, anular, recordar, extender el vencimiento, corregir destinatarios, ver el registro de auditoría y descargar los documentos originales y el PDF sellado.
- Webhooks firmados según Standard Webhooks: `GET` y `POST /v1/webhooks`, `GET`, `PATCH` y `DELETE /v1/webhooks/{id}`, `POST /v1/webhooks/{id}/test`, `POST /v1/webhooks/{id}/rotate-secret`, la lista de entregas y los reenvíos. Ver [Webhooks](/docs/webhooks).
- Errores `application/problem+json`, `Idempotency-Key` en cada `POST`, límites por clave y `X-Request-Id` en cada respuesta.
- La [referencia de la API](/docs/api) y estas guías.
