import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { MenuComponent, MenuItemDirective, MenuTriggerDirective } from './menu';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MenuComponent, MenuItemDirective, MenuTriggerDirective],
  template: `
    <st-menu label="Cuenta">
      <button stMenuTrigger type="button">Abrir</button>
      <button stMenuItem type="button">Uno</button>
      <button stMenuItem type="button">Dos</button>
    </st-menu>
  `,
})
class Host {}

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('st-menu', () => {
  async function setUp() {
    const fixture = TestBed.createComponent(Host);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const trigger = root.querySelector('[stMenuTrigger]') as HTMLButtonElement;
    const panel = root.querySelector('[role="menu"]') as HTMLElement;
    const items = [...root.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    const render = async () => {
      fixture.detectChanges();
      await settle();
      fixture.detectChanges();
    };
    return { trigger, panel, items, render };
  }

  it('opens on the trigger, focuses the first item and moves with the arrows', async () => {
    const { trigger, panel, items, render } = await setUp();
    expect(panel.hidden).toBe(true);
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    trigger.click();
    await render();
    expect(panel.hidden).toBe(false);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(items[0]);
    items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[1]);
    items[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    expect(document.activeElement).toBe(items[0]);
  });

  it('Escape closes and returns focus to the trigger; choosing an item closes', async () => {
    const { trigger, panel, items, render } = await setUp();
    trigger.click();
    await render();
    items[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await render();
    expect(panel.hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);
    trigger.click();
    await render();
    items[1].click();
    await render();
    expect(panel.hidden).toBe(true);
  });
});
