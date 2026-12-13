import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { SigningPage } from './signing.page';

describe('SigningPage', () => {
  it('renders the ceremony frame with the SignaTrak footer', () => {
    const fixture = TestBed.createComponent(SigningPage);
    fixture.componentRef.setInput('token', 'abc');
    fixture.detectChanges();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Proceso de firma');
    expect(text).toContain('Firma segura con SignaTrak');
  });
});
