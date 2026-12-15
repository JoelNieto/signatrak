# Navigation and motion

How the member app (senders, tú) is laid out and how it moves. The signer
ceremony, `/verificar` and the account screens keep their own minimal layouts.
Background, findings and mockups: the front end audit of 14 Dec 2026 (options
B and C were chosen). Code: `libs/web/feature-shell`.

## The shell

| Width          | Layout                                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 1280 px and up | Sidebar, 264 px. The member can collapse it to the rail; kept per browser.                                                      |
| 768 to 1279 px | Rail, 64 px: icons with names on hover and for screen readers; menus open beside it.                                            |
| Under 768 px   | Top bar (organization, search, bell, account) and bottom tabs: Sobres, Plantillas, Más. Más opens every destination as a sheet. |

The sidebar, top to bottom: logo and bell; organization menu (switch, Nueva
organización); "Nuevo sobre" split button (Subir documentos, Desde plantilla);
search (opens the command palette); Sobres with its views and counts; Plantillas;
Organización (Miembros; Configuración y marca for the Owner and Admins); the
collapse toggle; the account menu (Mi perfil, Seguridad y sesiones,
Preferencias de avisos, Cerrar sesión). Desarrolladores joins Organización with
FRD-08.

- **Envelope views** are the list's quick filters (FR-03-061) as addresses:
  `/?vista=requieren-mi-firma`, `esperando-a-otros`, `borradores`, `completados`,
  `vencidos-o-rechazados`. Counts come from the `envelopeCounts` query and refresh
  with live list updates. "Requieren mi firma" is the one highlighted count.
- **Focus mode**: routes with `data: { shell: 'focus', closeTo }` (the envelope
  and template editors) hide the sidebar and show a bar with Cerrar.
- **Page width**: every member page uses the `page` utility (1104 px of content,
  same padding).
- **Titles**: every route has a `title` message key; the tab reads
  "Sobres · SignaTrak".
- **Focus**: a "Saltar al contenido" link comes first; after each in-app
  navigation focus moves to the new page's `h1`.
- **Menus** use `st-menu` (`web/ui`), the WAI-ARIA menu button pattern.

## Command palette

Ctrl K (⌘K on Apple devices), the sidebar's search field, or the search icon
in the rail and phone bar. Groups: Recientes (last five envelopes opened, per
organization, in this browser), Ir a, Acciones, Sobres, Plantillas, Miembros
(Owner and Admins). Pages and actions are ranked in the browser
(`palette-ranking.ts`); envelopes, templates and members come from the
existing searches, five each. WAI-ARIA combobox: arrows move, Enter opens,
Esc closes.

## Motion

Tokens (`tokens.json` "motion", `libs/web/ui/src/styles/motion.css`):
`--motion-fast` 120 ms, `--motion-base` 200 ms, `--motion-slow` 320 ms;
`--ease-standard` cubic-bezier(0.2, 0, 0, 1) for entering,
`--ease-exit` cubic-bezier(0.4, 0, 1, 1) for leaving.

| Moment                        | Motion                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Between pages                 | Router view transition: content fades and rises 8 px (settles from above on Back); the sidebar, phone bar and tabs keep still. |
| List → envelope detail        | The envelope's title morphs into the heading.                                                                                  |
| Entering or leaving an editor | The sidebar slides out left, the focus bar slides down.                                                                        |
| Editor and ceremony steps     | The new step slides in 24 px from the side it comes from.                                                                      |
| Menus, bell                   | Fade and scale from 0.96, fast.                                                                                                |
| Dialogs, Más sheet, palette   | Backdrop fades; the box rises.                                                                                                 |
| Live status change            | The row is tinted with its status colour for 1 s.                                                                              |
| Confirmations                 | `st-toast` slides up 16 px, leaves after 5 s.                                                                                  |
| Sidebar collapse              | Width animates, base.                                                                                                          |

Rules: animate only opacity and transform (plus the sidebar's width); never on
page load; never longer than 320 ms; seal gold never animates. Under
`prefers-reduced-motion: reduce` every transition is instant. Browsers without
view transitions (Firefox today) change pages instantly.
