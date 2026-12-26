import { createEnvironmentInjector, EnvironmentInjector, type Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import * as dataAccess from '../index';

const services = Object.entries(dataAccess).filter(
  ([, value]) => typeof value === 'function' && 'ɵprov' in value,
) as [string, Type<unknown>][];

describe('provideDataAccess on a route (FR-04-052)', () => {
  it.each(services)('%s is created with the route, not in the app root', (_name, service) => {
    const route = createEnvironmentInjector(
      [dataAccess.provideDataAccess({ graphqlUrl: '', graphqlWsUrl: '', restUrl: '' })],
      TestBed.inject(EnvironmentInjector),
    );
    expect(route.get(service, null, { self: true })).toBeInstanceOf(service);
  });

  it('checks every service', () => expect(services.length).toBeGreaterThan(10));
});
