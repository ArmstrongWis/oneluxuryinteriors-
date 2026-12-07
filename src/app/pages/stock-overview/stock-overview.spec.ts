import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { StockOverview } from './stock-overview';
import { routes } from '../../app.routes';

describe('StockOverview', () => {
  let component: StockOverview;
  let fixture: ComponentFixture<StockOverview>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StockOverview],
      providers: [provideRouter(routes)],
    }).compileComponents();

    fixture = TestBed.createComponent(StockOverview);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
