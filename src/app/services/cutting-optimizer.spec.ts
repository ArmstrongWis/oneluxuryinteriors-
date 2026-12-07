import { TestBed } from '@angular/core/testing';

import { CuttingOptimizerService } from './cutting-optimizer';

describe('CuttingOptimizerService', () => {
  let service: CuttingOptimizerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(CuttingOptimizerService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });
  it('should fill the first rotated sheet with pieces that fit its remaining strip', () => {
    const result = service.optimize(
      [
        { id: 1, length: 1000, width: 600, quantity: 3 },
        { id: 2, length: 800, width: 400, quantity: 3 },
        { id: 3, length: 600, width: 300, quantity: 4 }
      ],
      {
        boardLength: 2440,
        boardWidth: 1220,
        kerf: 4,
        edgeTop: 10,
        edgeBottom: 10,
        edgeLeft: 10,
        edgeRight: 10,
        allowRotation: true
      }
    );
    expect(result.success).toBe(true);
    expect(result.sheets.length).toBe(2);
    expect(result.sheets[0].placements.filter(piece => piece.pieceId === 1).length).toBe(3);
    expect(result.sheets[0].placements.filter(piece => piece.pieceId === 3).length).toBe(3);
    expect(result.sheets[0].placements.filter(piece => piece.pieceId === 2).length).toBe(0);
    expect(result.sheets[1].placements.filter(piece => piece.pieceId === 2).length).toBe(3);
    expect(result.sheets[1].placements.filter(piece => piece.pieceId === 3).length).toBe(1);
    expect(result.sheets[0].placements.filter(piece => piece.pieceId === 1).every(piece => piece.rotated)).toBe(true);
    expect(result.sheets[0].placements.filter(piece => piece.pieceId === 3).every(piece => !piece.rotated)).toBe(true);
    expect(result.sheets[1].placements.filter(piece => piece.pieceId === 2).every(piece => piece.rotated)).toBe(true);
    expect(result.sheets[1].placements.find(piece => piece.pieceId === 3)?.rotated).toBe(true);
  });

  for (const cuttingMethod of ['guillotine', 'nesting'] as const) {
    it(`allows only selected parts to rotate in ${cuttingMethod} mode`, () => {
      const result = service.optimize(
        [
          { id: 1, length: 60, width: 100, quantity: 1, allowRotation: true },
          { id: 2, length: 60, width: 100, quantity: 1, allowRotation: false }
        ],
        {
          boardLength: 100,
          boardWidth: 60,
          kerf: 0,
          edgeTop: 0,
          edgeBottom: 0,
          edgeLeft: 0,
          edgeRight: 0,
          allowRotation: true,
          cuttingMethod
        }
      );

      expect(result.placedPieces).toBe(1);
      expect(result.unplacedPieces.reduce((total, piece) => total + piece.quantity, 0)).toBe(1);
      expect(result.sheets[0].placements[0]).toMatchObject({ pieceId: 1, rotated: true });
    });

    it(`blocks rotation when project-wide rotation is off in ${cuttingMethod} mode`, () => {
      const result = service.optimize(
        [{ id: 1, length: 60, width: 100, quantity: 1, allowRotation: true }],
        {
          boardLength: 100,
          boardWidth: 60,
          kerf: 0,
          edgeTop: 0,
          edgeBottom: 0,
          edgeLeft: 0,
          edgeRight: 0,
          allowRotation: false,
          cuttingMethod
        }
      );

      expect(result.placedPieces).toBe(0);
      expect(result.success).toBe(false);
    });
  }
});









