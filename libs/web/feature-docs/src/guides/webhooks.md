# Webhooks

Con un webhook, SignaTrak avisa a tu servidor cada vez que cambia un sobre: cuando se envía, cuando alguien firma, cuando todo queda sellado. Así no tienes que consultar la API cada pocos minutos.

Cada aviso es un `POST` con JSON a una URL tuya, firmado según la especificación [Standard Webhooks](https://www.standardwebhooks.com/), para que compruebes que viene de SignaTrak y que nadie lo cambió.

## Crear un webhook

En **Organización > Desarrolladores > Webhooks**, elige **Nuevo webhook** y escribe:

- **URL:** con `https://` y una dirección pública. No aceptamos direcciones de redes privadas ni locales.
- **Eventos:** todos, o solo los que te interesan.
- **Modos:** prueba, producción o ambos. Un webhook solo recibe los eventos de los sobres de los modos que elijas.

También puedes crearlo con una clave que tenga el permiso **Gestionar webhooks**:

```sh
curl -X POST "$SIGNATRAK_URL/v1/webhooks" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"url": "https://rrhh.empresa.com.pa/signatrak/webhooks", "events": ["envelope.completed", "recipient.declined"], "modes": ["test"], "description": "Contratos de RRHH"}'
```

```js
const created = await api('POST', '/v1/webhooks', {
  url: 'https://rrhh.empresa.com.pa/signatrak/webhooks',
  events: ['envelope.completed', 'recipient.declined'],
  modes: ['test'],
});
console.log(created.secret); // whsec_…
```

La respuesta trae el **secreto de firma** (`whsec_…`). Es la única vez que lo verás: guárdalo en tu servidor, por ejemplo en `SIGNATRAK_WEBHOOK_SECRET`. Cada organización puede tener hasta 10 webhooks.

Para comprobar que tu servidor recibe y verifica bien, envía un evento `ping` con **Enviar prueba** o con la API:

```sh
curl -X POST "$SIGNATRAK_URL/v1/webhooks/$WEBHOOK_ID/test" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY"
```

## Eventos

| Evento                    | Cuándo llega                                               |
| ------------------------- | ---------------------------------------------------------- |
| `envelope.created`        | Se creó un borrador, en la app o por la API                |
| `envelope.sent`           | Se envió el sobre                                          |
| `recipient.notified`      | Le tocó el turno a un destinatario y le enviamos el correo |
| `recipient.corrected`     | El remitente corrigió el nombre o el correo de alguien     |
| `recipient.viewed`        | Un destinatario abrió el sobre por primera vez             |
| `recipient.signed`        | Un firmante terminó                                        |
| `recipient.declined`      | Un firmante rechazó el sobre                               |
| `recipient.email_bounced` | Rebotó el correo de firma de un destinatario               |
| `envelope.completed`      | Todos firmaron y el PDF sellado ya se puede descargar      |
| `envelope.voided`         | El remitente anuló el sobre                                |
| `envelope.expired`        | El sobre venció sin completarse                            |
| `ping`                    | Lo pediste con **Enviar prueba**                           |

`envelope.completed` llega después del sellado, así que puedes descargar el PDF sellado en cuanto lo recibes.

## Qué recibes

Cada aviso es un `POST` con estos encabezados:

```text
Content-Type: application/json
webhook-id: 0f5e9b6c-3d0a-4a43-9a52-1f2b3c4d5e6f
webhook-timestamp: 1765900800
webhook-signature: v1,Hc7bJ3k…=
```

Y este cuerpo:

```json
{
  "id": "0f5e9b6c-3d0a-4a43-9a52-1f2b3c4d5e6f",
  "type": "recipient.signed",
  "createdAt": "2026-12-16T15:20:00.000Z",
  "livemode": false,
  "data": {
    "envelope": {
      "object": "envelope",
      "id": "5b0c…",
      "status": "sent",
      "metadata": { "employeeId": "E-1042" }
    },
    "recipient": { "object": "recipient", "id": "a91e…", "name": "Luis Gómez", "status": "signed" }
  }
}
```

- `data.envelope` tiene la misma forma que `GET /v1/envelopes/{id}`, incluida tu `metadata`. Se toma en el momento del primer intento de envío.
- `data.recipient` viene en los eventos `recipient.*`.
- Nunca enviamos documentos, enlaces de firma ni códigos de verificación. Para el PDF, usa la API con tu clave.
- En `ping`, `data` solo trae `webhookId`.

## Verificar la firma

Verifica cada aviso antes de usarlo. La firma es un HMAC-SHA256 de `{webhook-id}.{webhook-timestamp}.{cuerpo}` con tu secreto. Las bibliotecas de Standard Webhooks lo hacen por ti y además rechazan avisos de más de 5 minutos, para impedir que alguien repita uno viejo.

Verifica el cuerpo **tal como llegó**, sin convertirlo a JSON y de vuelta: cualquier cambio de espacios u orden rompe la firma.

En Node, con `npm install standardwebhooks` y Express:

```js
import express from 'express';
import { Webhook } from 'standardwebhooks';

const webhook = new Webhook(process.env.SIGNATRAK_WEBHOOK_SECRET);
const app = express();

app.post('/signatrak/webhooks', express.raw({ type: 'application/json' }), async (req, res) => {
  let event;
  try {
    event = webhook.verify(req.body.toString('utf8'), req.headers);
  } catch {
    return res.status(400).send('firma inválida');
  }
  res.status(204).end(); // Responde enseguida y procesa después.
  await procesar(event);
});
```

En Python, con `pip install standardwebhooks` y Flask:

```python
import os
from flask import Flask, request
from standardwebhooks.webhooks import Webhook

webhook = Webhook(os.environ["SIGNATRAK_WEBHOOK_SECRET"])
app = Flask(__name__)

@app.post("/signatrak/webhooks")
def recibir():
    try:
        event = webhook.verify(request.get_data(), dict(request.headers))
    except Exception:
        return "firma inválida", 400
    encolar(event)  # Procesa fuera de la petición.
    return "", 204
```

## Responde rápido

Un aviso cuenta como entregado cuando tu servidor responde con un código `2xx` en menos de **10 segundos**. Guarda el evento y procésalo después, en una cola o tarea aparte, para no pasarte del tiempo.

No seguimos redirecciones: un `301` o `302` cuenta como fallo. Usa la URL final.

## Reintentos

Si tu servidor no responde, tarda más de 10 segundos o responde algo que no es `2xx`, reintentamos el mismo aviso, con el mismo `webhook-id` y el mismo cuerpo:

| Intento | Espera desde el anterior |
| ------- | ------------------------ |
| 2       | 1 minuto                 |
| 3       | 5 minutos                |
| 4       | 30 minutos               |
| 5       | 2 horas                  |
| 6       | 6 horas                  |
| 7       | 12 horas                 |
| 8       | 24 horas                 |
| 9       | 48 horas                 |

Son unos 4 días en total. Si un webhook pasa **3 días** sin ninguna entrega exitosa, lo desactivamos y avisamos por correo y en la campana a los propietarios y administradores. Cuando tu servidor vuelva a funcionar, actívalo de nuevo; al activarlo no se reenvía nada de lo perdido, así que reenvía las entregas que necesites.

## Duplicados y orden

Cada aviso llega **al menos una vez**, y puede llegar más de una vez (por un reintento o un reenvío) o en otro orden que el de los hechos.

- **Deduplica por `webhook-id`:** guarda los que ya procesaste y descarta los repetidos.
- **No dependas del orden:** si te importa el estado actual, vuelve a leer el sobre.

```js
const envelope = await api('GET', `/v1/envelopes/${event.data.envelope.id}`);
```

## Entregas y reenvíos

En **Desarrolladores**, **Ver entregas** muestra los avisos de los últimos 30 días con el evento, el código HTTP, los intentos y la duración. **Reenviar** envía de nuevo el mismo evento, con el mismo `webhook-id`.

Con la API:

```sh
curl "$SIGNATRAK_URL/v1/webhooks/$WEBHOOK_ID/deliveries" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY"

curl -X POST "$SIGNATRAK_URL/v1/webhooks/$WEBHOOK_ID/deliveries/$DELIVERY_ID/replay" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY"
```

## Cambiar el secreto

Si crees que alguien conoce tu secreto, rótalo con **Rotar secreto** o con la API:

```sh
curl -X POST "$SIGNATRAK_URL/v1/webhooks/$WEBHOOK_ID/rotate-secret" \
  -H "Authorization: Bearer $SIGNATRAK_API_KEY"
```

La respuesta trae el secreto nuevo, una sola vez. Durante **24 horas** cada aviso lleva dos firmas en `webhook-signature`, una con el secreto nuevo y otra con el anterior, y las bibliotecas aceptan cualquiera de las dos. Cambia el secreto en tu servidor dentro de ese plazo.
