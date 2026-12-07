import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { EdgeBandInventory } from './edge-band-inventory';
import { routes } from '../../app.routes';

describe('EdgeBandInventory', () => {
  let component: EdgeBandInventory;
  let fixture: ComponentFixture<EdgeBandInventory>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EdgeBandInventory],
      providers: [provideRouter(routes)],
    }).compileComponents();

    fixture = TestBed.createComponent(EdgeBandInventory);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
