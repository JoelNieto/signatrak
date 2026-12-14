# @signatrak/web/feature-shell

The member app's shell: sidebar, tablet rail, phone tab bar, organization and account menus,
the notification bell and the command palette. Routes mark editor screens with
`data: { shell: 'focus' }` to hide the sidebar. Navigation model and motion rules:
`docs/design/navigation.md`.

Run `pnpm nx test web-feature-shell` to execute its unit tests.
