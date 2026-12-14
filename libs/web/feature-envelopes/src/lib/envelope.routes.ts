import type { Routes } from '@angular/router';
import { EnvelopeListPage } from './envelope-list/envelope-list.page';

export const envelopeRoutes: Routes = [
  { path: '', component: EnvelopeListPage },
  {
    path: 'sobres/:id',
    loadComponent: () => import('./detail/envelope-detail.page').then((m) => m.EnvelopeDetailPage),
  },
  {
    path: 'sobres/:id/editar',
    loadComponent: () => import('./editor/envelope-editor.page').then((m) => m.EnvelopeEditorPage),
  },
  // FRD-05
  {
    path: 'plantillas',
    loadComponent: () => import('./templates/template-list.page').then((m) => m.TemplateListPage),
  },
  {
    path: 'plantillas/:id/editar',
    loadComponent: () =>
      import('./templates/template-editor.page').then((m) => m.TemplateEditorPage),
  },
];
