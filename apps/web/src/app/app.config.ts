import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withFetch } from '@angular/common/http';
import {
  provideRouter,
  TitleStrategy,
  withComponentInputBinding,
  withInMemoryScrolling,
  withViewTransitions,
} from '@angular/router';
import { onShellViewTransition, SignaTrakTitleStrategy } from '@signatrak/web/ui';
import { appRoutes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      appRoutes,
      withComponentInputBinding(),
      // Account menu links land on a section of Mi perfil (#seguridad, #avisos).
      withInMemoryScrolling({ anchorScrolling: 'enabled', scrollPositionRestoration: 'enabled' }),
      // Motion (navigation audit): content cross-fades, the sidebar stays put.
      withViewTransitions({
        skipInitialTransition: true,
        onViewTransitionCreated: onShellViewTransition,
      }),
    ),
    // Audit finding A1: every page names itself in the browser tab.
    { provide: TitleStrategy, useClass: SignaTrakTitleStrategy },
    provideHttpClient(withFetch()),
  ],
};
