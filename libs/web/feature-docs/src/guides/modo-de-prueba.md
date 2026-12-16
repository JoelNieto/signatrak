# Modo de prueba

Cada clave de API trabaja en un modo: **prueba** o **producción**. Esta guía explica la diferencia, cómo pasar tu integración a producción y cómo responde la API cuando algo sale mal.

## Claves de prueba y de producción

|                                          | Prueba                       | Producción               |
| ---------------------------------------- | ---------------------------- | ------------------------ |
| Prefijo de la clave                      | `stk_test_`                  | `stk_live_`              |
| Correos a los firmantes                  | Sí, reales                   | Sí                       |
| Validez legal                            | Ninguna                      | Firma electrónica simple |
| Marca en cada página y en el certificado | «PRUEBA — sin validez legal» | Ninguna                  |
| Sello                                    | Certificado de prueba        | Certificado de SignaTrak |
| Verificable en /verificar                | No                           | Sí                       |
| Cuenta para tu plan                      | No                           | Sí                       |
| Se borra                                 | A los 30 días de creado      | Nunca automáticamente    |
| Creaciones y envíos por minuto           | 10                           | 20                       |

Cada modo solo ve sus propios sobres. Si pides con una clave de producción el id de un sobre de prueba, la respuesta es `404 notFound`, igual que con el sobre de otra organización. Las plantillas sí son las mismas en ambos modos.

Cada objeto trae `livemode`: `false` en prueba y `true` en producción. Úsalo para no mezclar datos en tu sistema.

> Las claves de prueba envían correos reales. Usa direcciones tuyas o de tu equipo, nunca las de clientes o empleados reales.

## Pasar a producción

1. En **Organización > Desarrolladores**, crea una clave de **Producción** con solo los permisos que necesitas.
2. Revisa a nombre de quién envía: los firmantes verán a esa persona como remitente.
3. Cambia `SIGNATRAK_API_KEY` en tu servidor. No hace falta cambiar nada más: las rutas y los campos son los mismos.
4. Envía un sobre real a tu propio correo y comprueba que el PDF sellado se verifica en /verificar.
5. Revoca la clave de prueba si ya no la usas.

Guarda las claves solo en tu servidor. La API no responde a llamadas desde un navegador con una clave, para que nunca termine en el código de una página web.

## Errores

Todos los errores llegan como `application/problem+json` con la misma forma:

```json
{
  "type": "about:blank",
  "title": "Unprocessable Content",
  "status": 422,
  "code": "unknownRole",
  "detail": "La plantilla no tiene el rol jefe.",
  "requestId": "1d4c2e65-70b4-406f-9e8a-fff396a11cf2",
  "params": { "key": "jefe" }
}
```

- `code` es estable y en inglés: úsalo en tu código. `detail` es el texto en español para mostrar o registrar.
- `requestId` también viene en el encabezado `X-Request-Id`. Inclúyelo si escribes a soporte.
- Los errores de validación traen `errors`, con la ruta de cada campo:

```json
{
  "status": 400,
  "code": "validationFailed",
  "errors": [
    {
      "path": "recipients.0.email",
      "code": "invalid",
      "message": "recipients.0.email must be a string"
    }
  ]
}
```

Los códigos más comunes:

| Estado | `code`              | Qué hacer                                                                      |
| ------ | ------------------- | ------------------------------------------------------------------------------ |
| 400    | `validationFailed`  | Corrige los campos de `errors`                                                 |
| 401    | `invalidApiKey`     | Revisa la clave y el encabezado `Authorization: Bearer …`                      |
| 401    | `keySenderInactive` | El remitente de la clave ya no puede enviar; un administrador debe elegir otro |
| 403    | `insufficientScope` | La clave no tiene el permiso; crea otra con él                                 |
| 404    | `notFound`          | No existe, es de otro modo u otra organización, o la plantilla es privada      |
| 409    | `envelopeNotDraft`  | El sobre ya se envió y no se puede editar                                      |
| 409    | `notSealed`         | El PDF sellado aún no está listo; reintenta en un minuto                       |
| 422    | `cannotSend`        | Falta algo para enviar; `params.issues` dice qué                               |
| 422    | `unknownRole`       | La plantilla no tiene ese rol; revisa `roles[].key`                            |
| 429    | `rateLimited`       | Espera los segundos de `Retry-After`                                           |

## Reintentos seguros

Las redes fallan. Para que repetir una llamada no cree dos sobres, envía el encabezado `Idempotency-Key` en cada `POST`, con un valor único por operación (hasta 255 caracteres):

```sh
curl -X POST "$SIGNATRAK_URL/v1/envelopes/$ENVELOPE_ID/send" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY" \
  -H "Idempotency-Key: enviar-E-1042"
```

```js
await api('POST', `/v1/envelopes/${process.env.ENVELOPE_ID}/send`, undefined, {
  'Idempotency-Key': 'enviar-E-1042',
});
```

- Si repites la llamada con la misma clave en las siguientes 24 horas, recibes la respuesta guardada, con el encabezado `Idempotent-Replayed: true`.
- Si usas la misma clave con otro cuerpo, la respuesta es `422 idempotencyKeyReused`.
- Si la primera llamada todavía está en curso, la respuesta es `409 idempotencyRequestInProgress`: espera y repite.
- Solo se guardan las respuestas correctas. Si la primera falló, puedes corregir y repetir con la misma clave.

Reintenta solo los errores `429`, `409 idempotencyRequestInProgress` y `5xx`, esperando cada vez más (1, 2, 4, 8 segundos…). Los demás `4xx` no cambian al repetir.

## Límites

Cada clave tiene dos límites por minuto:

- **120 solicitudes** de cualquier tipo.
- **20 creaciones o envíos** de sobres (10 con una clave de prueba).

Cada respuesta dice cuánto te queda:

```text
RateLimit-Limit: 120
RateLimit-Remaining: 117
RateLimit-Reset: 42
```

Al pasarte, la respuesta es `429 rateLimited` con `Retry-After` en segundos. Si necesitas más, escríbenos.

## Listas y paginación

Las listas devuelven `data` y `nextCursor`, del más nuevo al más antiguo. Pide la página siguiente con `cursor`, y el tamaño con `limit` (de 1 a 100, 25 por defecto):

```sh
curl "$SIGNATRAK_URL/v1/envelopes?limit=100&status=completed" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY"
```

```js
let cursor = null;
do {
  const query = new URLSearchParams({ limit: '100', status: 'completed' });
  if (cursor) query.set('cursor', cursor);
  const page = await api('GET', `/v1/envelopes?${query}`);
  for (const envelope of page.data) console.log(envelope.id, envelope.title);
  cursor = page.nextCursor;
} while (cursor);
```

Cuando `nextCursor` es `null`, no hay más páginas. Trata el cursor como un texto opaco: no lo construyas ni lo modifiques.
