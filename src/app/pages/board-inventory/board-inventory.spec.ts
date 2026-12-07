import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BoardInventory } from './board-inventory';

describe('BoardInventory', () => {
  let component: BoardInventory;
  let fixture: ComponentFixture<BoardInventory>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BoardInventory],
    }).compileComponents();

    fixture = TestBed.createComponent(BoardInventory);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
