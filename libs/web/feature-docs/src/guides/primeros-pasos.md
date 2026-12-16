# Primeros pasos

En esta guía creas una clave de prueba, eliges una plantilla, creas y envías un sobre desde tu propio sistema, lo sigues hasta que se firma y descargas el PDF sellado. Te toma unos 15 minutos.

Necesitas:

- Ser propietario o administrador de tu organización en SignaTrak.
- Una **plantilla compartida** con al menos un rol firmante. La API solo ve las plantillas compartidas; las privadas no aparecen.
- `curl`, o Node.js 18 o posterior.

> Las claves de prueba envían correos reales. Usa tu propio correo como firmante mientras pruebas.

## 1. Crea una clave de prueba

En SignaTrak, ve a **Organización > Desarrolladores** y elige **Crear clave**:

- **Modo:** Prueba. Los sobres llevan la marca PRUEBA y no tienen validez legal.
- **Permisos:** Leer plantillas, Leer sobres y Crear y gestionar sobres.
- **Enviar a nombre de:** el miembro que aparecerá como remitente de los sobres.

Copia la clave en cuanto aparezca: es la única vez que la verás completa. Guárdala junto con la dirección en la que abres SignaTrak:

```sh
export SIGNATRAK_URL="https://tu-dominio-de-signatrak"
export SIGNATRAK_API_KEY="stk_test_..."
```

Comprueba que funciona:

```sh
curl "$SIGNATRAK_URL/v1/me" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY"
```

La respuesta muestra el modo, los permisos y el miembro en cuyo nombre envía la clave:

```json
{
  "object": "api_key",
  "name": "Integración RR. HH.",
  "mode": "test",
  "livemode": false,
  "scopes": ["templates:read", "envelopes:read", "envelopes:write"],
  "sendAs": { "userId": "8c1f…", "name": "Ana Pérez" }
}
```

En Node, los ejemplos de esta guía usan esta pequeña función. Guárdala como `signatrak.mjs`:

```js
// signatrak.mjs
const BASE = process.env.SIGNATRAK_URL;
const KEY = process.env.SIGNATRAK_API_KEY;

export async function api(method, path, body, headers = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  });
  if (res.status === 302) return res.headers.get('location');
  if (res.status === 204) return null;
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.detail), { problem: data });
  return data;
}
```

```js
import { api } from './signatrak.mjs';

console.log(await api('GET', '/v1/me'));
```

## 2. Elige una plantilla

Lista las plantillas compartidas de tu organización:

```sh
curl "$SIGNATRAK_URL/v1/templates" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY"
```

```js
const { data } = await api('GET', '/v1/templates');
console.log(data.map((t) => `${t.id}  ${t.name}`));
```

Luego mira una en detalle. Te interesan dos listas:

- `roles[].key`: la clave de cada rol, por ejemplo `empleado`. Al crear el sobre dices quién ocupa cada rol. Un rol con `fixedPerson` ya tiene a su persona y puedes omitirlo.
- `fields[].key`: los campos que llena el remitente, por ejemplo `salario`. Los obligatorios deben tener valor antes de enviar.

```sh
export TEMPLATE_ID="(el id de la plantilla)"
curl "$SIGNATRAK_URL/v1/templates/$TEMPLATE_ID" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY"
```

```js
const template = await api('GET', `/v1/templates/${process.env.TEMPLATE_ID}`);
console.log(template.roles, template.fields);
```

Si `usable` es `false`, a la plantilla le falta un documento o un rol firmante: complétala en SignaTrak antes de usarla.

## 3. Crea y envía un sobre

Un solo `POST` copia la plantilla en un sobre, asigna las personas a los roles, llena los campos del remitente y, con `send: true`, lo envía. Si algo impide el envío, la respuesta lo explica y no queda ningún borrador.

```sh
curl -X POST "$SIGNATRAK_URL/v1/envelopes" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: contrato-E-1042" \
  -d '{
    "templateId": "'"$TEMPLATE_ID"'",
    "recipients": [
      { "role": "empleado", "name": "María González", "email": "tu-correo@example.com" }
    ],
    "fields": [{ "key": "salario", "value": "1,250.00" }],
    "metadata": { "employeeId": "E-1042" },
    "send": true
  }'
```

```js
const envelope = await api(
  'POST',
  '/v1/envelopes',
  {
    templateId: process.env.TEMPLATE_ID,
    recipients: [{ role: 'empleado', name: 'María González', email: 'tu-correo@example.com' }],
    fields: [{ key: 'salario', value: '1,250.00' }],
    metadata: { employeeId: 'E-1042' },
    send: true,
  },
  { 'Idempotency-Key': 'contrato-E-1042' },
);
console.log(envelope.id, envelope.status);
```

Algunos detalles:

- **`Idempotency-Key`**: si la red falla y repites la llamada con la misma clave, recibes la primera respuesta en lugar de un segundo sobre. Usa una clave por operación, por ejemplo el id del registro en tu sistema. Más en [Modo de prueba](/docs/modo-de-prueba#reintentos-seguros).
- **`metadata`**: hasta 20 pares de texto que SignaTrak guarda y te devuelve. Sirve para enlazar el sobre con tu sistema.
- **Sin `send`**, el sobre queda como borrador. Puedes cambiarlo con `PATCH /v1/envelopes/{id}` y enviarlo después con `POST /v1/envelopes/{id}/send`.
- Puedes cambiar `title`, `subject`, `message`, `expiresInDays` y los recordatorios de la plantilla en la misma llamada.

## 4. Sigue el sobre

Consulta el sobre cuando lo necesites:

```sh
export ENVELOPE_ID="(el id del sobre)"
curl "$SIGNATRAK_URL/v1/envelopes/$ENVELOPE_ID" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY"
```

```js
const current = await api('GET', `/v1/envelopes/${process.env.ENVELOPE_ID}`);
console.log(
  current.status,
  current.recipients.map((r) => `${r.name}: ${r.status}`),
);
```

| `status`    | Qué significa                                          |
| ----------- | ------------------------------------------------------ |
| `draft`     | Borrador, todavía no se envió                          |
| `sent`      | Enviado; nadie lo ha abierto                           |
| `viewed`    | Al menos un firmante lo abrió                          |
| `completed` | Todos firmaron; el PDF sellado está listo poco después |
| `declined`  | Un firmante lo rechazó                                 |
| `expired`   | Venció sin completarse                                 |
| `voided`    | Lo anuló el remitente                                  |

Cada destinatario tiene su propio `status`: `pending` (aún no le toca), `sent`, `viewed`, `signed` o `declined`.

Para encontrar sobres por tu propio id, filtra por metadata:

```sh
curl "$SIGNATRAK_URL/v1/envelopes?metadata=employeeId:E-1042" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY"
```

En vez de consultar, puedes recibir un aviso en tu servidor cada vez que el sobre cambia: lee la guía de [Webhooks](/docs/webhooks). Si consultas periódicamente, hazlo cada pocos minutos, no cada segundo: cada clave tiene un límite de solicitudes por minuto.

## 5. Descarga el PDF sellado

Cuando el sobre está `completed`, descarga el PDF combinado y sellado. La API responde con una redirección a un enlace de corta duración:

```sh
curl -L "$SIGNATRAK_URL/v1/envelopes/$ENVELOPE_ID/download" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY" \
  -o contrato-firmado.pdf
```

```js
import { writeFile } from 'node:fs/promises';

const url = await api('GET', `/v1/envelopes/${process.env.ENVELOPE_ID}/download`);
const pdf = await fetch(url);
await writeFile('contrato-firmado.pdf', Buffer.from(await pdf.arrayBuffer()));
```

Con `?part=certificate` obtienes el certificado de finalización, y con `?part=all` ambos en un ZIP. Si el sellado aún no termina, la respuesta es `409` con el código `notSealed`: vuelve a intentarlo en un minuto.

## Siguientes pasos

- Configura [Webhooks](/docs/webhooks) para enterarte al instante cuando alguien firma o cuando el PDF sellado está listo.
- Lee [Modo de prueba](/docs/modo-de-prueba) para pasar tu integración a producción y entender errores, reintentos y límites.
- Consulta la [referencia de la API](/docs/api) para ver cada endpoint y sus campos.
