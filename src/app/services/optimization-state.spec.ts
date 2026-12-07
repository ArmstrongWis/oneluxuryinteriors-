import { TestBed } from '@angular/core/testing';

import { OptimizationStateService } from './optimization-state';

describe('OptimizationStateService', () => {
  let service: OptimizationStateService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(OptimizationStateService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
});
