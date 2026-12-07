import { Injectable } from '@angular/core';

export interface OptimizerPiece {
  id: number;
  length: number;
  width: number;
  quantity: number;
  allowRotation?: boolean;
}

export interface OptimizerSettings {
  boardLength: number;
  boardWidth: number;
  kerf: number;
  edgeTop: number;
  edgeBottom: number;
  edgeLeft: number;
  edgeRight: number;
  allowRotation: boolean;
  cuttingMethod?: 'guillotine' | 'nesting' | string;
}

export interface PiecePlacement {
  pieceId: number;
  x: number;
  y: number;
  length: number;
  width: number;
  rotated: boolean;
}

export interface CutStep {
  number: number;
  direction: 'vertical' | 'horizontal';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  description: string;
}

export interface CuttingSheet {
  number: number;
  placements: PiecePlacement[];
  cutSequence: CutStep[];
}

export interface OptimizationResult {
  sheets: CuttingSheet[];
  totalPieces: number;
  placedPieces: number;
  unplacedPieces: OptimizerPiece[];
  success: boolean;
}

interface ExpandedPiece {
  id: number;
  length: number;
  width: number;
  allowRotation?: boolean;
}

interface PieceOrientation {
  length: number;
  width: number;
  rotated: boolean;
}

interface FreeRectangle {
  x: number;
  y: number;
  length: number;
  width: number;
}

type GuillotineSplit = 'vertical-first' | 'horizontal-first';
type PlacementScoring = 'area-fit' | 'short-side-fit' | 'future-fit';

interface PlacementCandidate {
  pieceIndex: number;
  rectangleIndex: number;
  orientation: PieceOrientation;
  split: GuillotineSplit;
  score: number;
}
interface SheetSearchState {
  remaining: ExpandedPiece[];
  freeRectangles: FreeRectangle[];
  placements: PiecePlacement[];
  cutSequence: CutStep[];
}

@Injectable({
  providedIn: 'root'
})
export class CuttingOptimizerService {
  private readonly fitTolerance = 0.000001;

  optimize(
    pieces: OptimizerPiece[],
    settings: OptimizerSettings
  ): OptimizationResult {
    const heuristicPlans = [
      this.optimizeWithStrategy(pieces, settings, 'area-fit', false),
      this.optimizeWithStrategy(pieces, settings, 'area-fit', true),
      this.optimizeWithStrategy(pieces, settings, 'short-side-fit', false),
      this.optimizeWithStrategy(pieces, settings, 'short-side-fit', true),
      this.optimizeWithStrategy(pieces, settings, 'future-fit', false),
      this.optimizeWithStrategy(pieces, settings, 'future-fit', true)
    ];

    // Both modes compare the direct cut strategies with look-ahead search. Nesting
    // searches more alternatives; Guillotine keeps a narrower search focused on
    // practical sequential saw cuts.
    const beamWidth = settings.cuttingMethod === 'guillotine' || settings.cuttingMethod === 'grid' || settings.cuttingMethod === 'gridding'
      ? 28
      : 36;
    return [...heuristicPlans, this.optimizeWithBeam(pieces, settings, beamWidth)]
      .reduce((best, candidate) => this.isBetterPlan(candidate, best, settings.kerf));
  }

  private optimizeGrid(pieces: OptimizerPiece[], settings: OptimizerSettings): OptimizationResult {
    const plans = [
      this.optimizeGridWithPreference(pieces, settings, 'area'),
      this.optimizeGridWithPreference(pieces, settings, 'longest-side'),
      this.optimizeGridWithPreference(pieces, settings, 'wide-first')
    ];
    return plans.reduce((best, candidate) => this.isBetterPlan(candidate, best, settings.kerf));
  }

  private optimizeGridWithPreference(
    pieces: OptimizerPiece[],
    settings: OptimizerSettings,
    preference: 'area' | 'longest-side' | 'wide-first'
  ): OptimizationResult {
    const totalPieces = pieces.reduce((total, piece) => total + piece.quantity, 0);
    const { boardLength, boardWidth, edgeTop, edgeRight, edgeBottom, edgeLeft, kerf, allowRotation } = settings;
    const usableLength = boardLength - edgeLeft - edgeRight;
    const usableWidth = boardWidth - edgeTop - edgeBottom;
    if (boardLength <= 0 || boardWidth <= 0 || kerf < 0 || edgeTop < 0 || edgeRight < 0 || edgeBottom < 0 || edgeLeft < 0 || usableLength <= 0 || usableWidth <= 0) {
      return { sheets: [], totalPieces, placedPieces: 0, unplacedPieces: [...pieces], success: false };
    }

    const remaining: ExpandedPiece[] = [];
    const unplacedPieces: OptimizerPiece[] = [];
    for (const piece of pieces) {
      if (piece.length <= 0 || piece.width <= 0 || piece.quantity <= 0 || !Number.isInteger(piece.quantity)) {
        unplacedPieces.push(piece);
        continue;
      }
      for (let count = 0; count < piece.quantity; count++) remaining.push({ id: piece.id, length: piece.length, width: piece.width, allowRotation: piece.allowRotation });
    }

    const sheets: CuttingSheet[] = [];
    let placedPieces = 0;
    const rightEdge = boardLength - edgeRight;
    const bottomEdge = boardWidth - edgeBottom;

    while (remaining.length) {
      const sheet: CuttingSheet = { number: sheets.length + 1, placements: [], cutSequence: [] };
      let y = edgeTop;

      while (remaining.length && y < bottomEdge - this.fitTolerance) {
        const availableHeight = bottomEdge - y;
        const anchors = remaining.flatMap((piece, pieceIndex) => this.getOrientations(piece, allowRotation)
          .filter(orientation => orientation.length <= usableLength + this.fitTolerance && orientation.width <= availableHeight + this.fitTolerance)
          .map(orientation => ({ pieceIndex, piece, orientation })));
        anchors.sort((a, b) => {
          const areaDifference = b.piece.length * b.piece.width - a.piece.length * a.piece.width;
          const longDifference = Math.max(b.piece.length, b.piece.width) - Math.max(a.piece.length, a.piece.width);
          const widthDifference = b.orientation.width - a.orientation.width;
          if (preference === 'wide-first' && widthDifference) return widthDifference;
          if (preference === 'longest-side' && longDifference) return longDifference;
          return areaDifference || longDifference || (b.orientation.width - a.orientation.width) || Number(a.orientation.rotated) - Number(b.orientation.rotated);
        });
        const anchor = anchors[0];
        if (!anchor) break;

        const rowY = y;
        const rowHeight = anchor.orientation.width;
        let nextX = edgeLeft;
        const anchorRightRemainder = rightEdge - (nextX + anchor.orientation.length);
        if (anchorRightRemainder > this.fitTolerance && anchorRightRemainder < kerf - this.fitTolerance) {
          const rightAlignedX = rightEdge - anchor.orientation.length;
          if (rightAlignedX > edgeLeft + this.fitTolerance) nextX = rightAlignedX;
        }
        sheet.placements.push({ pieceId: anchor.piece.id, x: nextX, y: rowY, length: anchor.orientation.length, width: anchor.orientation.width, rotated: anchor.orientation.rotated });
        nextX += anchor.orientation.length + kerf;
        remaining.splice(anchor.pieceIndex, 1);

        while (remaining.length && nextX < rightEdge - this.fitTolerance) {
          const rowCandidates = remaining.flatMap((piece, pieceIndex) => this.getOrientations(piece, allowRotation)
            .filter(orientation => {
              const verticalRemainder = rowHeight - orientation.width;
              if (orientation.width > rowHeight + this.fitTolerance || (verticalRemainder > this.fitTolerance && verticalRemainder < kerf - this.fitTolerance)) return false;
              let x = nextX;
              const horizontalRemainder = rightEdge - (x + orientation.length);
              if (horizontalRemainder > this.fitTolerance && horizontalRemainder < kerf - this.fitTolerance) x = rightEdge - orientation.length;
              return x >= nextX - this.fitTolerance && x + orientation.length <= rightEdge + this.fitTolerance;
            })
            .map(orientation => {
              let x = nextX;
              const horizontalRemainder = rightEdge - (x + orientation.length);
              if (horizontalRemainder > this.fitTolerance && horizontalRemainder < kerf - this.fitTolerance) x = rightEdge - orientation.length;
              const verticalRemainder = rowHeight - orientation.width;
              return { pieceIndex, piece, orientation, x, score: verticalRemainder * 100000 + Math.max(0, rightEdge - (x + orientation.length)) * 10 - piece.length * piece.width * 0.0001 };
            }));
          rowCandidates.sort((a, b) => a.score - b.score || Number(a.orientation.rotated) - Number(b.orientation.rotated));
          const candidate = rowCandidates[0];
          if (!candidate) break;
          sheet.placements.push({ pieceId: candidate.piece.id, x: candidate.x, y: rowY, length: candidate.orientation.length, width: candidate.orientation.width, rotated: candidate.orientation.rotated });
          nextX = candidate.x + candidate.orientation.length + kerf;
          remaining.splice(candidate.pieceIndex, 1);
        }

        y += rowHeight + kerf;
      }

      if (!sheet.placements.length) {
        for (const piece of remaining) unplacedPieces.push({ id: piece.id, length: piece.length, width: piece.width, quantity: 1 });
        remaining.length = 0;
        break;
      }
      placedPieces += sheet.placements.length;
      sheet.cutSequence = this.createGridCutSequence(sheet.placements, settings);
      sheets.push(sheet);
    }

    return { sheets, totalPieces, placedPieces, unplacedPieces, success: placedPieces === totalPieces && totalPieces > 0 };
  }

  private createGridCutSequence(placements: PiecePlacement[], settings: OptimizerSettings): CutStep[] {
    const sequence: CutStep[] = [];
    const groups = new Map<number, PiecePlacement[]>();
    for (const placement of placements) {
      const row = groups.get(placement.y) ?? [];
      row.push(placement);
      groups.set(placement.y, row);
    }
    const rows = [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([y, row]) => ({ y, pieces: row.sort((a, b) => a.x - b.x), height: Math.max(...row.map(piece => piece.width)) }));
    const usableLength = settings.boardLength - settings.edgeLeft - settings.edgeRight;
    const boardRight = settings.boardLength - settings.edgeRight;

    for (let index = 0; index < rows.length - 1; index++) {
      const row = rows[index];
      const y = row.y + row.height + settings.kerf / 2;
      sequence.push({ number: sequence.length + 1, direction: 'horizontal', x1: settings.edgeLeft, y1: y, x2: settings.edgeLeft + usableLength, y2: y, description: `Separate grid row ${index + 1}` });
    }
    for (const [rowIndex, row] of rows.entries()) {
      for (const [pieceIndex, piece] of row.pieces.entries()) {
        const cutX = piece.x + piece.length + settings.kerf / 2;
        if (boardRight - piece.x - piece.length >= settings.kerf - this.fitTolerance) {
          sequence.push({ number: sequence.length + 1, direction: 'vertical', x1: cutX, y1: row.y, x2: cutX, y2: row.y + row.height, description: `Separate piece ${piece.pieceId} in grid row ${rowIndex + 1}` });
        }
        if (row.height - piece.width >= settings.kerf - this.fitTolerance) {
          const cutY = row.y + piece.width + settings.kerf / 2;
          sequence.push({ number: sequence.length + 1, direction: 'horizontal', x1: piece.x, y1: cutY, x2: piece.x + piece.length, y2: cutY, description: `Trim piece ${piece.pieceId} from its grid row` });
        }
      }
    }
    return sequence;
  }

  private isBetterPlan(candidate: OptimizationResult, current: OptimizationResult, kerf: number): OptimizationResult {
    if (candidate.placedPieces !== current.placedPieces) {
      return candidate.placedPieces > current.placedPieces ? candidate : current;
    }
    if (candidate.sheets.length !== current.sheets.length) {
      return candidate.sheets.length < current.sheets.length ? candidate : current;
    }

    // Prefer plans that use each earlier sheet more fully before opening the next one.
    // This keeps small pieces from being displaced by a larger local fit when both plans
    // use the same total number of sheets.
    const sheetCount = Math.max(candidate.sheets.length, current.sheets.length);
    for (let index = 0; index < sheetCount; index++) {
      const candidateArea = (candidate.sheets[index]?.placements ?? []).reduce(
        (area, placement) => area + placement.length * placement.width,
        0
      );
      const currentArea = (current.sheets[index]?.placements ?? []).reduce(
        (area, placement) => area + placement.length * placement.width,
        0
      );
      if (Math.abs(candidateArea - currentArea) > this.fitTolerance) {
        return candidateArea > currentArea ? candidate : current;
      }
    }

    const candidateBoundingArea = candidate.sheets.reduce((sum, sheet) => sum + this.getPlacementBoundingArea(sheet.placements), 0);
    const currentBoundingArea = current.sheets.reduce((sum, sheet) => sum + this.getPlacementBoundingArea(sheet.placements), 0);
    if (Math.abs(candidateBoundingArea - currentBoundingArea) > this.fitTolerance) {
      return candidateBoundingArea < currentBoundingArea ? candidate : current;
    }

    const candidateAlignment = candidate.sheets.reduce((sum, sheet) => sum + this.getLayoutAlignmentScore(sheet.placements, kerf), 0);
    const currentAlignment = current.sheets.reduce((sum, sheet) => sum + this.getLayoutAlignmentScore(sheet.placements, kerf), 0);
    if (Math.abs(candidateAlignment - currentAlignment) > this.fitTolerance) {
      return candidateAlignment > currentAlignment ? candidate : current;
    }

    const candidateRotationMix = candidate.sheets.reduce((sum, sheet) => sum + this.getRotationMixPenalty(sheet.placements), 0);
    const currentRotationMix = current.sheets.reduce((sum, sheet) => sum + this.getRotationMixPenalty(sheet.placements), 0);
    if (candidateRotationMix !== currentRotationMix) {
      return candidateRotationMix < currentRotationMix ? candidate : current;
    }

    const candidateCuts = candidate.sheets.reduce((sum, sheet) => sum + sheet.cutSequence.length, 0);
    const currentCuts = current.sheets.reduce((sum, sheet) => sum + sheet.cutSequence.length, 0);
    return candidateCuts < currentCuts ? candidate : current;
  }

  private getPlacementBoundingArea(placements: PiecePlacement[]): number {
    if (!placements.length) return 0;
    const minX = Math.min(...placements.map(piece => piece.x));
    const minY = Math.min(...placements.map(piece => piece.y));
    const maxX = Math.max(...placements.map(piece => piece.x + piece.length));
    const maxY = Math.max(...placements.map(piece => piece.y + piece.width));
    return (maxX - minX) * (maxY - minY);
  }

  private getLayoutAlignmentScore(placements: PiecePlacement[], kerf: number): number {
    if (placements.length < 2) return 0;
    const coordinateTolerance = Math.max(this.fitTolerance, kerf * 0.001);
    const rounded = (value: number): number => Math.round(value * 1000) / 1000;
    const rowCounts = new Map<number, number>();
    const columnCounts = new Map<number, number>();
    for (const piece of placements) {
      const row = rounded(piece.y);
      const column = rounded(piece.x);
      rowCounts.set(row, (rowCounts.get(row) ?? 0) + 1);
      columnCounts.set(column, (columnCounts.get(column) ?? 0) + 1);
    }
    let score = 0;
    for (const count of [...rowCounts.values(), ...columnCounts.values()]) score += count * (count - 1) / 2;

    for (let i = 0; i < placements.length; i++) {
      for (let j = i + 1; j < placements.length; j++) {
        const a = placements[i], b = placements[j];
        const verticalOverlap = Math.min(a.y + a.width, b.y + b.width) - Math.max(a.y, b.y);
        const horizontalOverlap = Math.min(a.x + a.length, b.x + b.length) - Math.max(a.x, b.x);
        const touchHorizontally = verticalOverlap > coordinateTolerance && (
          Math.abs(a.x + a.length + kerf - b.x) <= coordinateTolerance ||
          Math.abs(b.x + b.length + kerf - a.x) <= coordinateTolerance
        );
        const touchVertically = horizontalOverlap > coordinateTolerance && (
          Math.abs(a.y + a.width + kerf - b.y) <= coordinateTolerance ||
          Math.abs(b.y + b.width + kerf - a.y) <= coordinateTolerance
        );
        if (touchHorizontally || touchVertically) score += 2;
      }
    }
    return score / placements.length;
  }
  private getRotationMixPenalty(placements: PiecePlacement[]): number {
    const orientationCounts = new Map<number, { normal: number; rotated: number }>();
    for (const placement of placements) {
      const counts = orientationCounts.get(placement.pieceId) ?? { normal: 0, rotated: 0 };
      if (placement.rotated) counts.rotated++;
      else counts.normal++;
      orientationCounts.set(placement.pieceId, counts);
    }
    return [...orientationCounts.values()].reduce((sum, counts) => sum + Math.min(counts.normal, counts.rotated), 0);
  }
  private optimizeWithBeam(pieces: OptimizerPiece[], settings: OptimizerSettings, beamWidth = 28): OptimizationResult {
    const totalPieces = pieces.reduce((sum, piece) => sum + piece.quantity, 0);
    const { boardLength, boardWidth, kerf, edgeTop, edgeBottom, edgeLeft, edgeRight, allowRotation } = settings;
    const invalidSettings = boardLength <= 0 || boardWidth <= 0 || kerf < 0 ||
      edgeTop < 0 || edgeBottom < 0 || edgeLeft < 0 || edgeRight < 0;
    const usableLength = boardLength - edgeLeft - edgeRight;
    const usableWidth = boardWidth - edgeTop - edgeBottom;
    if (invalidSettings || usableLength <= 0 || usableWidth <= 0) {
      return { sheets: [], totalPieces, placedPieces: 0, unplacedPieces: [...pieces], success: false };
    }

    const remaining: ExpandedPiece[] = [];
    const unplacedPieces: OptimizerPiece[] = [];
    for (const piece of pieces) {
      if (piece.length <= 0 || piece.width <= 0 || piece.quantity <= 0 || !Number.isInteger(piece.quantity)) {
        unplacedPieces.push(piece);
        continue;
      }
      for (let i = 0; i < piece.quantity; i++) {
        remaining.push({ id: piece.id, length: piece.length, width: piece.width, allowRotation: piece.allowRotation });
      }
    }
    remaining.sort((a, b) => b.length * b.width - a.length * a.width || Math.max(b.length, b.width) - Math.max(a.length, a.width));

    const sheets: CuttingSheet[] = [];
    let placedPieces = 0;
    while (remaining.length) {
      const state = this.searchBestSheet(remaining, sheets.length + 1, settings, beamWidth);
      if (!state.placements.length) {
        for (const piece of remaining) {
          unplacedPieces.push({ id: piece.id, length: piece.length, width: piece.width, quantity: 1 });
        }
        break;
      }
      sheets.push({ number: sheets.length + 1, placements: state.placements, cutSequence: state.cutSequence });
      placedPieces += state.placements.length;
      remaining.splice(0, remaining.length, ...state.remaining);
    }

    return { sheets, totalPieces, placedPieces, unplacedPieces, success: placedPieces === totalPieces && totalPieces > 0 };
  }

  private searchBestSheet(pieces: ExpandedPiece[], sheetNumber: number, settings: OptimizerSettings, beamWidth: number): SheetSearchState {
    const initial: SheetSearchState = {
      remaining: pieces.map(piece => ({ ...piece })),
      freeRectangles: [{
        x: settings.edgeLeft,
        y: settings.edgeTop,
        length: settings.boardLength - settings.edgeLeft - settings.edgeRight,
        width: settings.boardWidth - settings.edgeTop - settings.edgeBottom
      }],
      placements: [],
      cutSequence: []
    };
    const candidateLimit = 10;
    const terminalStates: SheetSearchState[] = [];
    let beam = [initial];
    let depth = 0;

    while (beam.length && depth < pieces.length) {
      const expanded: SheetSearchState[] = [];
      for (const state of beam) {
        const options = this.enumerateSheetPlacements(state, settings).slice(0, candidateLimit);
        if (!options.length) {
          terminalStates.push(state);
          continue;
        }

        for (const option of options) {
          const next: SheetSearchState = {
            remaining: state.remaining.map(piece => ({ ...piece })),
            freeRectangles: state.freeRectangles.map(rectangle => ({ ...rectangle })),
            placements: [...state.placements],
            cutSequence: [...state.cutSequence]
          };
          const piece = next.remaining[option.pieceIndex];
          const free = next.freeRectangles[option.rectangleIndex];
          next.placements.push({
            pieceId: piece.id,
            x: free.x,
            y: free.y,
            length: option.orientation.length,
            width: option.orientation.width,
            rotated: option.orientation.rotated
          });
          next.freeRectangles.splice(option.rectangleIndex, 1);
          const workingSheet: CuttingSheet = { number: sheetNumber, placements: next.placements, cutSequence: next.cutSequence };
          next.freeRectangles.push(...this.splitFreeRectangle(
            free, option.orientation, piece.id, option.split, settings.kerf, workingSheet
          ));
          next.remaining.splice(option.pieceIndex, 1);
          expanded.push(next);
        }
      }

      if (!expanded.length) break;
      const unique = new Map<string, SheetSearchState>();
      for (const state of expanded) {
        const key = this.sheetSearchKey(state);
        const existing = unique.get(key);
        if (!existing || this.sheetSearchScore(state, settings.allowRotation, settings.kerf) > this.sheetSearchScore(existing, settings.allowRotation, settings.kerf)) unique.set(key, state);
      }
      beam = [...unique.values()]
        .sort((a, b) => this.sheetSearchScore(b, settings.allowRotation, settings.kerf) - this.sheetSearchScore(a, settings.allowRotation, settings.kerf))
        .slice(0, beamWidth);
      depth++;
    }

    terminalStates.push(...beam);
    return terminalStates.sort((a, b) => this.compareSheetSearchStates(b, a, settings.kerf))[0] ?? initial;
  }

  private enumerateSheetPlacements(state: SheetSearchState, settings: OptimizerSettings): PlacementCandidate[] {
    const candidates: PlacementCandidate[] = [];
    for (let rectangleIndex = 0; rectangleIndex < state.freeRectangles.length; rectangleIndex++) {
      const free = state.freeRectangles[rectangleIndex];
      const freeArea = free.length * free.width;
      for (let pieceIndex = 0; pieceIndex < state.remaining.length; pieceIndex++) {
        const piece = state.remaining[pieceIndex];
        for (const orientation of this.getOrientations(piece, settings.allowRotation)) {
          if (orientation.length > free.length + this.fitTolerance || orientation.width > free.width + this.fitTolerance) continue;
          const leftoverLength = Math.max(0, free.length - orientation.length);
          const leftoverWidth = Math.max(0, free.width - orientation.width);
          const areaWaste = Math.max(0, freeArea - orientation.length * orientation.width);
          const shortSideWaste = Math.min(leftoverLength, leftoverWidth);
          const longSideWaste = Math.max(leftoverLength, leftoverWidth);
          const primarySplit = this.chooseSplit(free, orientation, settings.kerf);
          const alternateSplit: GuillotineSplit = primarySplit === 'vertical-first' ? 'horizontal-first' : 'vertical-first';
          const positionPenalty = free.y * 0.01 + free.x * 0.005;
          const score = areaWaste + shortSideWaste * shortSideWaste * 0.01 + longSideWaste * longSideWaste * 0.001 + positionPenalty - (orientation.rotated ? 0.1 : 0);
          candidates.push({ pieceIndex, rectangleIndex, orientation, split: primarySplit, score });
          candidates.push({ pieceIndex, rectangleIndex, orientation, split: alternateSplit, score: score + 0.01 });
        }
      }
    }
    return candidates.sort((a, b) => a.score - b.score);
  }

  private sheetSearchKey(state: SheetSearchState): string {
    const remaining = state.remaining.map(piece => `${piece.id}:${piece.length}x${piece.width}`).sort().join(',');
    const free = state.freeRectangles.map(rect => `${rect.x.toFixed(2)}:${rect.y.toFixed(2)}:${rect.length.toFixed(2)}x${rect.width.toFixed(2)}`).sort().join(',');
    return `${remaining}|${free}`;
  }

  private sheetSearchScore(state: SheetSearchState, allowRotation: boolean, kerf: number): number {
    const usedArea = state.placements.reduce((sum, piece) => sum + piece.length * piece.width, 0);
    const largestNextFit = this.getLargestFitInOffcuts(state.remaining, state.freeRectangles, allowRotation);
    const directionChanges = state.cutSequence.slice(1).filter((cut, index) => cut.direction !== state.cutSequence[index].direction).length;
    const alignmentBonus = this.getLayoutAlignmentScore(state.placements, kerf) * 10;
    return usedArea + largestNextFit * 0.9 + alignmentBonus - state.cutSequence.length * 20 - directionChanges * 30;
  }

  private compareSheetSearchStates(a: SheetSearchState, b: SheetSearchState, kerf: number): number {
    const areaA = a.placements.reduce((sum, piece) => sum + piece.length * piece.width, 0);
    const areaB = b.placements.reduce((sum, piece) => sum + piece.length * piece.width, 0);
    return areaA - areaB || a.placements.length - b.placements.length ||
      this.getRotationMixPenalty(b.placements) - this.getRotationMixPenalty(a.placements) ||
      this.getPlacementBoundingArea(b.placements) - this.getPlacementBoundingArea(a.placements) ||
      this.getLayoutAlignmentScore(a.placements, kerf) - this.getLayoutAlignmentScore(b.placements, kerf) ||
      b.cutSequence.length - a.cutSequence.length;
  }

  private getLargestFitInOffcuts(pieces: ExpandedPiece[], freeRectangles: FreeRectangle[], allowRotation: boolean): number {
    for (const piece of pieces) {
      if (freeRectangles.some(rectangle => this.getOrientations(piece, allowRotation).some(orientation =>
        orientation.length <= rectangle.length + this.fitTolerance && orientation.width <= rectangle.width + this.fitTolerance
      ))) return piece.length * piece.width;
    }
    return 0;
  }
  private optimizeWithStrategy(
    pieces: OptimizerPiece[],
    settings: OptimizerSettings,
    scoring: PlacementScoring,
    preferRotatedOnTie: boolean
  ): OptimizationResult {
    const sheets: CuttingSheet[] = [];
    const unplacedPieces: OptimizerPiece[] = [];
    const totalPieces = pieces.reduce((total, piece) => total + piece.quantity, 0);

    const {
      boardLength,
      boardWidth,
      kerf,
      edgeTop,
      edgeBottom,
      edgeLeft,
      edgeRight,
      allowRotation
    } = settings;

    if (
      boardLength <= 0 ||
      boardWidth <= 0 ||
      kerf < 0 ||
      edgeTop < 0 ||
      edgeBottom < 0 ||
      edgeLeft < 0 ||
      edgeRight < 0
    ) {
      return { sheets: [], totalPieces, placedPieces: 0, unplacedPieces: [...pieces], success: false };
    }

    const usableLength = boardLength - edgeLeft - edgeRight;
    const usableWidth = boardWidth - edgeTop - edgeBottom;

    if (usableLength <= 0 || usableWidth <= 0) {
      return { sheets: [], totalPieces, placedPieces: 0, unplacedPieces: [...pieces], success: false };
    }

    const remainingPieces: ExpandedPiece[] = [];

    for (const piece of pieces) {
      if (
        piece.length <= 0 ||
        piece.width <= 0 ||
        piece.quantity <= 0 ||
        !Number.isInteger(piece.quantity)
      ) {
        unplacedPieces.push(piece);
        continue;
      }

      for (let index = 0; index < piece.quantity; index++) {
        remainingPieces.push({
          id: piece.id,
          length: piece.length,
          width: piece.width,
          allowRotation: piece.allowRotation
        });
      }
    }

    // Larger pieces win ties between similarly good fits.
    remainingPieces.sort((a, b) =>
      (b.length * b.width) - (a.length * a.width) ||
      Math.max(b.length, b.width) - Math.max(a.length, a.width)
    );

    let placedPieces = 0;

    while (remainingPieces.length > 0) {
      const sheet: CuttingSheet = {
        number: sheets.length + 1,
        placements: [],
        cutSequence: []
      };

      // These are non-overlapping offcuts made by actual guillotine cuts.
      const freeRectangles: FreeRectangle[] = [{
        x: edgeLeft,
        y: edgeTop,
        length: usableLength,
        width: usableWidth
      }];

      // Recheck every remaining piece against every offcut before opening a sheet.
      while (remainingPieces.length > 0) {
        const candidate = this.findBestPlacement(
          remainingPieces,
          freeRectangles,
          kerf,
          allowRotation,
          scoring,
          preferRotatedOnTie
        );

        if (!candidate) break;

        const piece = remainingPieces[candidate.pieceIndex];
        const free = freeRectangles[candidate.rectangleIndex];
        const orientation = candidate.orientation;

        sheet.placements.push({
          pieceId: piece.id,
          x: free.x,
          y: free.y,
          length: orientation.length,
          width: orientation.width,
          rotated: orientation.rotated
        });

        freeRectangles.splice(candidate.rectangleIndex, 1);
        freeRectangles.push(...this.splitFreeRectangle(
          free,
          orientation,
          piece.id,
          candidate.split,
          kerf,
          sheet
        ));

        remainingPieces.splice(candidate.pieceIndex, 1);
        placedPieces++;
      }

      if (sheet.placements.length === 0) {
        for (const piece of remainingPieces) {
          unplacedPieces.push({
            id: piece.id,
            length: piece.length,
            width: piece.width,
            quantity: 1
          });
        }
        break;
      }

      sheets.push(sheet);
    }

    return {
      sheets,
      totalPieces,
      placedPieces,
      unplacedPieces,
      success: placedPieces === totalPieces && totalPieces > 0
    };
  }

  private findBestPlacement(
    pieces: ExpandedPiece[],
    freeRectangles: FreeRectangle[],
    kerf: number,
    allowRotation: boolean,
    scoring: PlacementScoring,
    preferRotatedOnTie: boolean
  ): PlacementCandidate | null {
    let best: PlacementCandidate | null = null;

    for (let rectangleIndex = 0; rectangleIndex < freeRectangles.length; rectangleIndex++) {
      const free = freeRectangles[rectangleIndex];
      const freeArea = free.length * free.width;

      for (let pieceIndex = 0; pieceIndex < pieces.length; pieceIndex++) {
        const piece = pieces[pieceIndex];

        for (const orientation of this.getOrientations(piece, allowRotation)) {
          if (
            orientation.length > free.length + this.fitTolerance ||
            orientation.width > free.width + this.fitTolerance
          ) {
            continue;
          }

          const leftoverLength = Math.max(0, free.length - orientation.length);
          const leftoverWidth = Math.max(0, free.width - orientation.width);
          const areaWaste = Math.max(0, freeArea - orientation.length * orientation.width);
          const shortSideWaste = Math.min(leftoverLength, leftoverWidth);
          const longSideWaste = Math.max(leftoverLength, leftoverWidth);
          const split = this.chooseSplit(free, orientation, kerf);
          const nextFitArea = scoring === 'future-fit'
            ? this.getLargestNextFitArea(pieces, pieceIndex, free, orientation, split, kerf, allowRotation)
            : 0;

          // Avoid a large local fit if it blocks a useful next piece in the new offcut.
          const score = scoring === 'short-side-fit'
            ? shortSideWaste + longSideWaste * 0.001 + areaWaste * 0.000001
            : scoring === 'future-fit'
              ? areaWaste + shortSideWaste * shortSideWaste * 0.01 + longSideWaste * longSideWaste * 0.001 - nextFitArea
              : areaWaste + shortSideWaste * shortSideWaste * 0.01 + longSideWaste * longSideWaste * 0.001;
          if (
            !best ||
            score < best.score ||
            (score === best.score && orientation.rotated === preferRotatedOnTie && best.orientation.rotated !== preferRotatedOnTie)
          ) {
            best = { pieceIndex, rectangleIndex, orientation, split, score };
          }
        }
      }
    }

    return best;
  }

  private getLargestNextFitArea(
    pieces: ExpandedPiece[],
    selectedPieceIndex: number,
    free: FreeRectangle,
    orientation: PieceOrientation,
    split: GuillotineSplit,
    kerf: number,
    allowRotation: boolean
  ): number {
    const offcuts = this.splitFreeRectangle(
      free,
      orientation,
      pieces[selectedPieceIndex].id,
      split,
      kerf,
      { number: 0, placements: [], cutSequence: [] }
    );
    // Pieces stay sorted by descending area during packing, so the first fit is
    // the largest valuable follow-up piece for this offcut.
    for (let pieceIndex = 0; pieceIndex < pieces.length; pieceIndex++) {
      if (pieceIndex === selectedPieceIndex) continue;
      const piece = pieces[pieceIndex];
      const fitsAnOffcut = offcuts.some(offcut =>
        this.getOrientations(piece, allowRotation).some(nextOrientation =>
          nextOrientation.length <= offcut.length + this.fitTolerance &&
          nextOrientation.width <= offcut.width + this.fitTolerance
        )
      );
      if (fitsAnOffcut) return piece.length * piece.width;
    }

    return 0;
  }

  private chooseSplit(
    free: FreeRectangle,
    piece: PieceOrientation,
    kerf: number
  ): GuillotineSplit {
    const remainingLength = Math.max(0, free.length - piece.length - kerf);
    const remainingWidth = Math.max(0, free.width - piece.width - kerf);

    const verticalRightArea = remainingLength * free.width;
    const verticalBottomArea = piece.length * remainingWidth;
    const horizontalRightArea = remainingLength * piece.width;
    const horizontalBottomArea = free.length * remainingWidth;

    const verticalLargestOffcut = Math.max(verticalRightArea, verticalBottomArea);
    const horizontalLargestOffcut = Math.max(horizontalRightArea, horizontalBottomArea);

    if (verticalLargestOffcut !== horizontalLargestOffcut) {
      return verticalLargestOffcut > horizontalLargestOffcut
        ? 'vertical-first'
        : 'horizontal-first';
    }

    const verticalKerfArea = kerf * (piece.length + free.width);
    const horizontalKerfArea = kerf * (free.length + piece.width);
    return verticalKerfArea <= horizontalKerfArea
      ? 'vertical-first'
      : 'horizontal-first';
  }

  private splitFreeRectangle(
    free: FreeRectangle,
    piece: PieceOrientation,
    pieceId: number,
    split: GuillotineSplit,
    kerf: number,
    sheet: CuttingSheet
  ): FreeRectangle[] {
    const remainingLength = free.length - piece.length - kerf;
    const remainingWidth = free.width - piece.width - kerf;
    const hasRightOffcut = remainingLength > this.fitTolerance;
    const hasBottomOffcut = remainingWidth > this.fitTolerance;
    const offcuts: FreeRectangle[] = [];

    if (split === 'vertical-first') {
      if (hasRightOffcut) {
        this.addCut(
          sheet,
          'vertical',
          free.x + piece.length + kerf / 2,
          free.y,
          free.x + piece.length + kerf / 2,
          free.y + free.width,
          'Vertical cut after piece ' + pieceId
        );
        offcuts.push({
          x: free.x + piece.length + kerf,
          y: free.y,
          length: remainingLength,
          width: free.width
        });
      }

      if (hasBottomOffcut) {
        this.addCut(
          sheet,
          'horizontal',
          free.x,
          free.y + piece.width + kerf / 2,
          free.x + piece.length,
          free.y + piece.width + kerf / 2,
          'Horizontal cut below piece ' + pieceId
        );
        offcuts.push({
          x: free.x,
          y: free.y + piece.width + kerf,
          length: piece.length,
          width: remainingWidth
        });
      }
    } else {
      if (hasBottomOffcut) {
        this.addCut(
          sheet,
          'horizontal',
          free.x,
          free.y + piece.width + kerf / 2,
          free.x + free.length,
          free.y + piece.width + kerf / 2,
          'Horizontal cut below piece ' + pieceId
        );
        offcuts.push({
          x: free.x,
          y: free.y + piece.width + kerf,
          length: free.length,
          width: remainingWidth
        });
      }

      if (hasRightOffcut) {
        this.addCut(
          sheet,
          'vertical',
          free.x + piece.length + kerf / 2,
          free.y,
          free.x + piece.length + kerf / 2,
          free.y + piece.width,
          'Vertical cut after piece ' + pieceId
        );
        offcuts.push({
          x: free.x + piece.length + kerf,
          y: free.y,
          length: remainingLength,
          width: piece.width
        });
      }
    }

    return offcuts;
  }

  private getOrientations(
    piece: ExpandedPiece,
    allowRotation: boolean
  ): PieceOrientation[] {
    const normal: PieceOrientation = {
      length: piece.length,
      width: piece.width,
      rotated: false
    };

    if (!allowRotation || piece.allowRotation === false) return [normal];

    const orientations: PieceOrientation[] = [normal];

    if (piece.length !== piece.width) {
      orientations.push({
        length: piece.width,
        width: piece.length,
        rotated: true
      });
    }

    return orientations;
  }

  private addCut(
    sheet: CuttingSheet,
    direction: 'vertical' | 'horizontal',
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    description: string
  ): void {
    sheet.cutSequence.push({
      number: sheet.cutSequence.length + 1,
      direction,
      x1,
      y1,
      x2,
      y2,
      description
    });
  }
}










