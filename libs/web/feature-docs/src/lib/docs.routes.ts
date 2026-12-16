import type { Routes } from '@angular/router';
import { ApiReferencePage } from './api-reference.page';
import { DocsLayout } from './docs-layout';
import { GuidePage } from './guide.page';

/** `/docs` (FR-08-069..073): public guides and the API reference, no account needed. */
export const docsRoutes: Routes = [
  {
    path: '',
    component: DocsLayout,
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'primeros-pasos' },
      { path: 'api', component: ApiReferencePage, title: 'title.docs' },
      { path: ':slug', component: GuidePage, title: 'title.docs' },
    ],
  },
];
