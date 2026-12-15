import type { Routes } from '@angular/router';
import { EnvelopeListPage } from './envelope-list/envelope-list.page';

export const envelopeRoutes: Routes = [
  { path: '', component: EnvelopeListPage, title: 'envelopes.title' },
  {
    path: 'sobres/:id',
    title: 'title.envelope',
    loadComponent: () => import('./detail/envelope-detail.page').then((m) => m.EnvelopeDetailPage),
  },
  {
    path: 'sobres/:id/editar',
    title: 'title.editor',
    // The editor works without the sidebar; Cerrar returns to the list.
    data: { shell: 'focus', closeTo: '/' },
    loadComponent: () => import('./editor/envelope-editor.page').then((m) => m.EnvelopeEditorPage),
  },
  // FRD-05
  {
    path: 'plantillas',
    title: 'templates.title',
    loadComponent: () => import('./templates/template-list.page').then((m) => m.TemplateListPage),
  },
  {
    path: 'plantillas/:id/editar',
    title: 'title.templateEditor',
    data: { shell: 'focus', closeTo: '/plantillas' },
    loadComponent: () =>
      import('./templates/template-editor.page').then((m) => m.TemplateEditorPage),
  },
];
