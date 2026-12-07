import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { OptimizationResults } from './optimization-results';
import { routes } from '../../app.routes';

describe('OptimizationResults', () => {
  let component: OptimizationResults;
  let fixture: ComponentFixture<OptimizationResults>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OptimizationResults],
      providers: [provideRouter(routes)],
    }).compileComponents();

    fixture = TestBed.createComponent(OptimizationResults);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
