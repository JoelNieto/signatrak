import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from './status-badge';

describe('StatusBadge', () => {
  const render = (status: string) => {
    const fixture = TestBed.createComponent(StatusBadge);
    fixture.componentRef.setInput('status', status);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('shows the Spanish word with its colour', () => {
    const el = render('completed');
    expect(el.textContent?.trim()).toBe('Firmado');
    expect(el.querySelector('span')?.className).toContain('text-success');
  });

  it('uses the neutral badge for Anulado', () => {
    const el = render('voided');
    expect(el.textContent?.trim()).toBe('Anulado');
    expect(el.querySelector('span')?.className).toContain('text-ink-muted');
  });
});
