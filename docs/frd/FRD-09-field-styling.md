# SignaTrak MVP — FRD-09 Field styling

Dec 26, 2026 · Joel Nieto

> Exported from the claude.ai doc on 2026-12-27 (doc revision 20). The doc (https://claude.ai/artifact/NR3NfWNNHwXEtu3VwhN2cu) is where it is edited; re-export here when it changes. Approved 2026-12-26.

## Summary and scope

Senders choose how the text of a field looks on the document: colour, bold, italic, size, alignment and font. The style is set per field in the Campos step, and it looks the same in the editor, in the signing page and in the sealed PDF.

Today every field prints in one dark ink, regular Helvetica, left-aligned, at up to 11 pt. That stays the default, so existing drafts, templates and sent envelopes print as they do now.

| Field type | What can be styled |
| --- | --- |
| Texto, Nombre, Fecha de firma, Lista | Everything |
| Sender fields: Texto, Fecha, Número, Lista | Everything |
| Casilla | Colour of the tick |
| Firma, Iniciales | Nothing: they print as the signer adopted them |

**Out of scope:** formatting part of a value (one bold word), custom or uploaded fonts, backgrounds and borders on the printed page, styles chosen by the signer, organization-wide default styles, and the field’s signer colour in the editor (FR-03-021), which never prints.

## Decisions

Joel approved all eight decisions as recommended on 26/12/2026.

| # | Topic | Recommendation | Main alternative |
| --- | --- | --- | --- |
| D1 | Colours | A fixed palette of five: Tinta (default), Negro, Azul, Rojo, Gris. Each is readable on white paper. | Any hex colour, which allows text too pale to read in a signed document. |
| D2 | Fonts | Three standard PDF families: Sans (Helvetica), Serif (Times), Mono (Courier). | Embedded brand fonts, which add licences and file size. |
| D3 | Size | Automático (default, as today) or a fixed size from 8 to 24 pt. | Fixed sizes only, which changes how existing fields print. |
| D4 | Text that does not fit | It shrinks to fit, even with a fixed size. | Keep the size and cut the text, which can hide part of a signed value. |
| D5 | Who sets the style | Only the sender, before sending. | Let signers style their own answers. |
| D6 | Fields that share a key | The value is shared; the style belongs to each placement. | One style per key, which blocks a bold name in a heading and a regular one in the body. |
| D7 | Public API | Styles come from the template. No new API parameters. | Style overrides when creating an envelope. |
| D8 | Underline | Leave it out: it reads as a link or a blank to fill in. | Add it beside bold and italic. |

## User stories

| ID | As a | I want to | So that |
| --- | --- | --- | --- |
| US-09-01 | Sender | match a field’s font and size to the contract around it | the finished document looks like one piece |
| US-09-02 | Sender | make key values bold or coloured | the salary or the start date stands out |
| US-09-03 | Sender | centre or right-align a value | names sit under signature lines and amounts line up |
| US-09-04 | Sender | give several fields the same style at once | I don’t repeat the work on a long document |
| US-09-05 | Template owner | save styles in the template | every envelope made from it looks right |
| US-09-06 | Signer | see my answers as they will print | the sealed copy holds no surprises |

## Functional requirements

### Setting the style

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-09-001 | Selecting a field in Campos shows an “Estilo del texto” group in its properties, with only the options its type allows. Firma and Iniciales do not show it. | Must |
| FR-09-002 | Color is a list of the palette in BR-09-01 by name, with a swatch of the chosen colour. | Must |
| FR-09-003 | Negrita and Cursiva are independent icon toggles and can be combined. | Must |
| FR-09-004 | Tamaño offers Automático and 8, 9, 10, 11, 12, 14, 16, 18, 20 and 24 pt. | Must |
| FR-09-005 | Alineación offers izquierda, centro and derecha as icon buttons. In a multi-line Texto it applies to every line. | Must |
| FR-09-006 | Fuente offers Sans, Serif and Mono. | Should |
| FR-09-007 | Every change shows on the page at once, is saved like any other field change, and counts in undo and redo (FR-03-022). | Must |
| FR-09-008 | “Aplicar a todos los campos de texto” copies the style to every text field in the same document, as one undoable action. Casillas take only the colour. | Should |
| FR-09-009 | “Restablecer estilo” returns the field to the default. | Should |
| FR-09-010 | A new field starts with the default style; duplicating a field keeps its style. | Must |

### Showing and printing it

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-09-020 | The editor, the signing page, the PDF preview (FR-03-028) and the sealed PDF (FR-06-011) use one shared rule for colour, font, size and alignment. | Must |
| FR-09-021 | In the signing page a filled value shows in its style. Prompts, borders and the “next field” mark keep the app’s own look. | Must |
| FR-09-022 | Sender values (FR-05-056) and the automatic Nombre and Fecha de firma show in their style too. | Must |

### Templates and copies

| ID | Requirement | Priority |
| --- | --- | --- |
| FR-09-030 | The template editor offers the same options, and an envelope made from the template gets a copy of the styles (BR-05-03). | Must |
| FR-09-031 | “Guardar como plantilla” and Duplicar keep the styles, for envelopes and templates. | Must |
| FR-09-032 | An envelope created through the public API prints with its template’s styles. | Must |

## Business rules

| ID | Rule |
| --- | --- |
| BR-09-01 | The palette is Tinta (the current ink), Negro, Azul, Rojo and Gris. Each has a contrast of at least 4.5:1 on white. Seal gold is not offered: it is kept for certification. |
| BR-09-02 | The style is stored by name (`blue`), not as a colour code. The printed shade of a name does not change once released. |
| BR-09-03 | Automático prints at up to 11 pt. A single-line value is also at most 70% of the box height, as in the sealed PDF today. The signing page adopts this rule; it currently allows up to 14 pt. |
| BR-09-04 | A single-line value that is wider or taller than its box shrinks until it fits. A multi-line value wraps first, then shrinks until every line fits. No line is ever left out. |
| BR-09-05 | A style never changes a value, whether it is required, or its limits. |
| BR-09-06 | Styles are fixed once the envelope is sent, like the fields themselves (BR-03-07). |
| BR-09-07 | The server refuses a style the field’s type does not allow, or a value outside the lists above. |
| BR-09-08 | A field with no stored style uses the default. Existing fields need no data change. |
| BR-09-09 | Only those who can edit the draft or template can change its styles; another organization gets not found (XR-03, XR-04). |
| BR-09-10 | A new value must print complete at 6 pt or more. A signer’s longer Texto answer is refused when they save it. A sender value that does not fit every box it goes to blocks sending, in the app and by API. Values already saved in sent envelopes still print, as small as they need. |
| BR-09-11 | A text with characters its font lacks (Ł, Я, ≥) prints whole in Liberation Sans, whatever font was chosen. Characters that font also lacks (emoji, Chinese, Vietnamese) are refused by name: in a signer’s answer when they save it, and before sending in sender values, Lista options and the names Nombre prints. In envelopes already sent they show as □, so sealing never stops on a character. |

## Screens and messages

The style group sits in the field’s properties, below its label and required settings. It works by keyboard, and each control has a name a screen reader can say.

| Control | Text on screen |
| --- | --- |
| Group heading | Estilo del texto |
| Colour | Color: Tinta, Negro, Azul, Rojo, Gris |
| Bold, italic | Icons named Negrita, Cursiva |
| Size | Tamaño: Automático, 8 pt … 24 pt |
| Alignment | Icons named Alinear a la izquierda, Centrar, Alinear a la derecha |
| Font | Fuente: Sans, Serif, Mono |
| Copy to others | Aplicar a todos los campos de texto |
| After copying | Estilo aplicado a {n} campos. |
| Reset | Restablecer estilo |
| Hint under a fixed size | Si el texto no cabe, se reduce para que se lea completo. |
| Signer’s answer too long | Su respuesta no cabe en el espacio del documento. Escríbala más corta. |
| Signer’s answer cannot print | El documento no puede mostrar estos caracteres: {caracteres}. Quítelos para continuar. |
| Sender value cannot print | El documento no puede mostrar estos caracteres: {caracteres}. Quítalos. |
| Sender value too long | No cabe en su espacio del documento. Acorta el texto o agranda el campo en Campos. |
| Refused by the server | Ese estilo no está disponible para este campo. |

## Data and API

Envelope fields and template fields each gain one optional `style` value. Empty means the default.

| Property | Values | Default |
| --- | --- | --- |
| `colour` | `ink`, `black`, `blue`, `red`, `grey` | `ink` |
| `bold` | true, false | false |
| `italic` | true, false | false |
| `size` | `auto` (sent and stored as null) or one of the sizes in FR-09-004 | `auto` |
| `align` | `left`, `center`, `right` | `left` |
| `font` | `sans`, `serif`, `mono` | `sans` |

- **GraphQL:** the field type and its input gain `style`, for envelopes and templates.
- **Signing page:** its field data and the sender values it shows include `style`.
- **Public API and webhooks:** no change (D7).
- **Audit:** no new event types. Styles only change before sending.

## Acceptance criteria

| ID | Given | When | Then |
| --- | --- | --- | --- |
| AC-09-01 | a Texto set to blue, bold, 14 pt, centred, in a box with room for it | the envelope is completed | the sealed PDF prints it that way, and the signer saw it that way |
| AC-09-02 | a draft made before this feature | it is sent and completed | its fields print exactly as before |
| AC-09-03 | a single-line Texto fixed at 24 pt in a narrow box | the signer types a long answer | the text shrinks and prints complete |
| AC-09-04 | a selected Firma | the sender opens its properties | “Estilo del texto” is not shown |
| AC-09-05 | a Casilla set to red | the signer ticks it | the tick prints red |
| AC-09-06 | two sender fields with the same key, one bold | the sender fills the value | both show the value, and only one is bold |
| AC-09-07 | a template with styled fields | an envelope is created from it, in the app or by API | the envelope’s fields have the same styles |
| AC-09-08 | a style copied to all text fields | the sender presses undo once | every field returns to its earlier style |
| AC-09-09 | a sent envelope | someone tries to change a style | the change is refused |
| AC-09-10 | a request with a colour outside the palette, or bold on a Firma | the server receives it | it is refused and nothing is saved |
| AC-09-11 | a Texto too narrow for an answer at 6 pt | the signer saves the answer | they are asked to shorten it, and the field keeps its earlier value |
| AC-09-12 | a sender value too long for one of its boxes at 6 pt | the sender opens Datos del sobre or tries to send | the value is pointed out, and the envelope cannot be sent until it fits |
| AC-09-13 | a value with letters from another European alphabet | the envelope is completed | the sealed PDF and the certificate print them |
| AC-09-14 | a value, name or option with an emoji | it is saved by the signer, or the sender tries to send | it is refused, naming the character |
| AC-09-15 | an envelope whose sealing had failed on a character | the sealing job runs again | it is sealed, with □ in that place |

## Open questions

- [ ] **Rojo:** should red be offered for contract values? The preview and test marks («Vista previa: sin validez», «PRUEBA») already print in red.
- [x] **Smallest readable size:** 6 pt, answered 2026-12-27 (BR-09-10).
- [ ] **Organization default:** do notaries and law firms need one house style for all new fields? It is out of scope here.
