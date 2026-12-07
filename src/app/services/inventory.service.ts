import { Injectable, effect, inject, signal } from '@angular/core';
import { FirestoreUserDataService } from './firestore-user-data.service';
import { CompanyAccessService } from './company-access.service';

export interface BoardStock {
  id: number;
  boardCode?: string;
  matchingEdgeBandCode?: string;
  material: string;
  thickness: number;
  length: number;
  width: number;
  quantity: number;
  unitCost?: number;
  dateAdded: string;
}

export interface EdgeBandStock {
  id: number;
  edgeBandCode?: string;
  matchingBoardCode?: string;
  type: string;
  colour: string;
  colourCode?: string;
  thickness: number;
  length: number;
  unitCost?: number;
  dateAdded: string;
}

export type StockTransactionType =
  | 'addition'
  | 'sale'
  | 'project'
  | 'adjustment';

export interface StockTransaction {
  id: number;
  date: string;
  reference: string;
  material: string;
  transactionType: StockTransactionType;
  quantity: number;
  unit: string;
  notes: string;
  customerName?: string;
  saleAmount?: number;
  saleSource?: 'direct' | 'project';
  saleId?: string;
  stockCollection?: 'boards' | 'edgeBands';
  stockId?: string;
}

export interface ProjectStockCompletion {
  projectReference: string;

  boardSuppliedByWorkshop: boolean;
  edgeBandSuppliedByWorkshop: boolean;

  boardMaterial: string;
  boardThickness: number;
  boardLength: number;
  boardWidth: number;
  requiredBoardQuantity: number;
  workshopBoardQuantity?: number;

  edgeBandStockId?: number | null;
  requiredEdgeBandLength: number;
  workshopEdgeBandLength?: number;
}

export interface ProjectCompletionResult {
  success: boolean;
  message: string;
}

@Injectable({
  providedIn: 'root'
})
export class InventoryService {

  private readonly cloudData = inject(FirestoreUserDataService);
  private readonly companyAccess = inject(CompanyAccessService);
  readonly dataRevision = signal(0);

  private readonly boardStorageKey = 'sketchcut_board_inventory';
  private readonly edgeBandStorageKey = 'sketchcut_edge_band_inventory';
  private readonly transactionStorageKey = 'sketchcut_stock_transactions';
  private readonly completedProjectsKey = 'sketchcut_completed_projects';

  private boardStock: BoardStock[] = [];
  private edgeBandStock: EdgeBandStock[] = [];
  private transactions: StockTransaction[] = [];
  private completedProjects: string[] = [];

  constructor() {
    this.loadBoards();
    this.loadEdgeBands();
    this.loadTransactions();
    this.loadCompletedProjects();
    effect(() => {
      const revision = this.cloudData.dataRevision();
      if (!revision) return;
      this.loadBoards();
      this.loadEdgeBands();
      this.loadTransactions();
      this.loadCompletedProjects();
      this.dataRevision.update(value => value + 1);
    });
  }

  // =========================================
  // BOARD INVENTORY
  // =========================================

  private loadBoards(): void {
    if (typeof window === 'undefined') return;

    try {
      const savedBoards = localStorage.getItem(this.boardStorageKey);
      this.boardStock = savedBoards ? JSON.parse(savedBoards) : [];
    } catch {
      this.boardStock = [];
    }
  }

  private saveBoards(): void {
    if (typeof window === 'undefined') return;

    try {
      localStorage.setItem(
        this.boardStorageKey,
        JSON.stringify(this.boardStock)
      );
    } catch (error) {
      console.error('Could not save board inventory:', error);
    }
  }

  getBoards(): BoardStock[] {
    return [...this.boardStock];
  }

  addBoard(board: Omit<BoardStock, 'id' | 'dateAdded'>): void {
    if (!this.companyAccess.canManageInventory()) return;
    const newBoard: BoardStock = {
      ...board,
      id: Date.now(),
      dateAdded: new Date().toISOString()
    };

    this.boardStock.push(newBoard);
    this.saveBoards();
    this.cloudData.persistListItem(this.boardStorageKey, newBoard);

    this.recordTransaction({
      reference: 'BOARD-STOCK',
      material: `${board.material} ${board.thickness}mm`,
      transactionType: 'addition',
      quantity: board.quantity,
      unit: 'boards',
      notes: `Added ${board.length} Ã— ${board.width} mm boards`
    });
  }

  updateBoard(
    id: number,
    changes: Pick<BoardStock, 'boardCode' | 'matchingEdgeBandCode' | 'material' | 'thickness' | 'length' | 'width' | 'quantity' | 'unitCost'>
  ): void {
    if (!this.companyAccess.canManageInventory()) return;
    const board = this.boardStock.find(item => item.id === id);
    if (!board) return;

    const quantityDifference = changes.quantity - board.quantity;
    Object.assign(board, changes);
    this.saveBoards();
    this.cloudData.persistListItem(this.boardStorageKey, board);

    this.recordTransaction({
      reference: 'BOARD-ADJUSTMENT',
      material: `${board.material} ${board.thickness}mm`,
      transactionType: 'adjustment',
      quantity: quantityDifference,
      unit: 'boards',
      notes: 'Board stock details updated'
    });
  }

  updateBoardQuantity(id: number, quantity: number): void {
    if (!this.companyAccess.canManageInventory()) return;
    const board = this.boardStock.find(item => item.id === id);

    if (board && board.quantity !== quantity) {
      const difference = quantity - board.quantity;

      board.quantity = quantity;
      this.saveBoards();
      this.cloudData.persistListItem(this.boardStorageKey, board);

      this.recordTransaction({
        reference: 'BOARD-ADJUSTMENT',
        material: `${board.material} ${board.thickness}mm`,
        transactionType: 'adjustment',
        quantity: difference,
        unit: 'boards',
        notes: 'Board stock quantity adjusted'
      });
    }
  }

  deleteBoard(id: number): void {
    if (!this.companyAccess.canManageInventory()) return;
    const board = this.boardStock.find(item => item.id === id);

    if (board) {
      this.recordTransaction({
        reference: 'BOARD-DELETED',
        material: `${board.material} ${board.thickness}mm`,
        transactionType: 'adjustment',
        quantity: -board.quantity,
        unit: 'boards',
        notes: 'Board stock record deleted'
      });

      this.boardStock = this.boardStock.filter(
        item => item.id !== id
      );

      this.saveBoards();
      this.cloudData.deleteListItem(this.boardStorageKey, id);
    }
  }

  // =========================================
  // EDGE BAND INVENTORY
  // =========================================

  private loadEdgeBands(): void {
    if (typeof window === 'undefined') return;

    try {
      const savedEdgeBands = localStorage.getItem(
        this.edgeBandStorageKey
      );

      this.edgeBandStock = savedEdgeBands
        ? JSON.parse(savedEdgeBands)
        : [];
    } catch {
      this.edgeBandStock = [];
    }
  }

  private saveEdgeBands(): void {
    if (typeof window === 'undefined') return;

    try {
      localStorage.setItem(
        this.edgeBandStorageKey,
        JSON.stringify(this.edgeBandStock)
      );
    } catch (error) {
      console.error('Could not save edge band inventory:', error);
    }
  }

  getEdgeBands(): EdgeBandStock[] {
    return [...this.edgeBandStock];
  }

  addEdgeBand(
    edgeBand: Omit<EdgeBandStock, 'id' | 'dateAdded'>
  ): void {
    if (!this.companyAccess.canManageInventory()) return;
    const newEdgeBand: EdgeBandStock = {
      ...edgeBand,
      id: Date.now(),
      dateAdded: new Date().toISOString()
    };

    this.edgeBandStock.push(newEdgeBand);
    this.saveEdgeBands();
    this.cloudData.persistListItem(this.edgeBandStorageKey, newEdgeBand);

    this.recordTransaction({
      reference: 'EDGE-BAND-STOCK',
      material: `${edgeBand.type} ${edgeBand.colour} ${edgeBand.thickness}mm`,
      transactionType: 'addition',
      quantity: edgeBand.length,
      unit: 'm',
      notes: edgeBand.colourCode
        ? `Edge band stock added. Colour code: ${edgeBand.colourCode}`
        : 'Edge band stock added'
    });
  }

  updateEdgeBand(
    id: number,
    changes: Pick<EdgeBandStock, 'edgeBandCode' | 'matchingBoardCode' | 'type' | 'colour' | 'colourCode' | 'thickness' | 'length' | 'unitCost'>
  ): void {
    if (!this.companyAccess.canManageInventory()) return;
    const edgeBand = this.edgeBandStock.find(item => item.id === id);
    if (!edgeBand) return;

    const lengthDifference = changes.length - edgeBand.length;
    Object.assign(edgeBand, changes);
    this.saveEdgeBands();
    this.cloudData.persistListItem(this.edgeBandStorageKey, edgeBand);

    this.recordTransaction({
      reference: 'EDGE-BAND-ADJUSTMENT',
      material: `${edgeBand.type} ${edgeBand.colour} ${edgeBand.thickness}mm`,
      transactionType: 'adjustment',
      quantity: lengthDifference,
      unit: 'm',
      notes: 'Edge band stock details updated'
    });
  }

  updateEdgeBandLength(id: number, length: number): void {
    if (!this.companyAccess.canManageInventory()) return;
    const edgeBand = this.edgeBandStock.find(
      item => item.id === id
    );

    if (edgeBand && edgeBand.length !== length) {
      const difference = length - edgeBand.length;

      edgeBand.length = length;
      this.saveEdgeBands();
      this.cloudData.persistListItem(this.edgeBandStorageKey, edgeBand);

      this.recordTransaction({
        reference: 'EDGE-BAND-ADJUSTMENT',
        material: `${edgeBand.type} ${edgeBand.colour} ${edgeBand.thickness}mm`,
        transactionType: 'adjustment',
        quantity: difference,
        unit: 'm',
        notes: 'Edge band length adjusted'
      });
    }
  }

  deleteEdgeBand(id: number): void {
    if (!this.companyAccess.canManageInventory()) return;
    const edgeBand = this.edgeBandStock.find(
      item => item.id === id
    );

    if (edgeBand) {
      this.recordTransaction({
        reference: 'EDGE-BAND-DELETED',
        material: `${edgeBand.type} ${edgeBand.colour} ${edgeBand.thickness}mm`,
        transactionType: 'adjustment',
        quantity: -edgeBand.length,
        unit: 'm',
        notes: 'Edge band stock record deleted'
      });

      this.edgeBandStock = this.edgeBandStock.filter(
        item => item.id !== id
      );

      this.saveEdgeBands();
      this.cloudData.deleteListItem(this.edgeBandStorageKey, id);
    }
  }

  // =========================================
  // COMPLETED PROJECTS
  // =========================================

  private loadCompletedProjects(): void {
    if (typeof window === 'undefined') return;

    try {
      const saved = localStorage.getItem(
        this.completedProjectsKey
      );

      this.completedProjects = saved ? JSON.parse(saved) : [];
    } catch {
      this.completedProjects = [];
    }
  }

  isProjectCompleted(projectReference: string): boolean {
    return this.completedProjects.includes(projectReference);
  }

  async completeProject(
    completion: ProjectStockCompletion
  ): Promise<ProjectCompletionResult> {

    if (!this.companyAccess.canManageInventory()) {
      return { success: false, message: 'Only an Admin or Super Admin can deduct stock for project completion.' };
    }

    const reference = completion.projectReference.trim();
    const boardQuantityToDeduct = completion.workshopBoardQuantity ??
      (completion.boardSuppliedByWorkshop ? completion.requiredBoardQuantity : 0);
    const edgeBandLengthToDeduct = completion.workshopEdgeBandLength ??
      (completion.edgeBandSuppliedByWorkshop ? completion.requiredEdgeBandLength : 0);

    if (!reference) {
      return {
        success: false,
        message: 'A project reference is required.'
      };
    }

    if (this.isProjectCompleted(reference)) {
      return {
        success: false,
        message: 'This project has already been completed and its stock deducted.'
      };
    }

    if (
      !Number.isFinite(completion.requiredBoardQuantity) ||
      !Number.isFinite(completion.requiredEdgeBandLength) ||
      !Number.isFinite(boardQuantityToDeduct) ||
      !Number.isFinite(edgeBandLengthToDeduct) ||
      completion.requiredBoardQuantity < 0 ||
      completion.requiredEdgeBandLength < 0 ||
      boardQuantityToDeduct < 0 ||
      boardQuantityToDeduct > completion.requiredBoardQuantity ||
      edgeBandLengthToDeduct < 0 ||
      edgeBandLengthToDeduct > completion.requiredEdgeBandLength ||
      !Number.isInteger(completion.requiredBoardQuantity) ||
      !Number.isInteger(boardQuantityToDeduct)
    ) {
      return {
        success: false,
        message: 'Invalid material quantities.'
      };
    }
    // -----------------------------------------
    // CHECK BOARD STOCK
    // -----------------------------------------

    const boardDeductions: {
      board: BoardStock;
      quantity: number;
    }[] = [];

    if (boardQuantityToDeduct > 0) {

      const matchingBoards = this.boardStock
        .filter(board =>
          board.material.trim().toLowerCase() ===
            completion.boardMaterial.trim().toLowerCase() &&
          board.thickness === completion.boardThickness &&
          (
            (
              board.length === completion.boardLength &&
              board.width === completion.boardWidth
            ) ||
            (
              board.length === completion.boardWidth &&
              board.width === completion.boardLength
            )
          )
        )
        .sort((a, b) =>
          a.dateAdded.localeCompare(b.dateAdded)
        );

      const availableBoards = matchingBoards.reduce(
        (total, board) => total + board.quantity,
        0
      );

      if (availableBoards < boardQuantityToDeduct) {
        return {
          success: false,
          message:
            `Insufficient board stock. Required from workshop: ${boardQuantityToDeduct}, available: ${availableBoards}.`
        };
      }

      let remainingBoards = boardQuantityToDeduct;

      for (const board of matchingBoards) {

        if (remainingBoards <= 0) break;

        const quantityToDeduct = Math.min(
          board.quantity,
          remainingBoards
        );

        if (quantityToDeduct > 0) {
          boardDeductions.push({
            board,
            quantity: quantityToDeduct
          });

          remainingBoards -= quantityToDeduct;
        }
      }
    }

    // -----------------------------------------
    // CHECK EDGE BAND STOCK
    // -----------------------------------------

    let selectedEdgeBand: EdgeBandStock | undefined;

    if (
      edgeBandLengthToDeduct > 0
    ) {

      selectedEdgeBand = this.edgeBandStock.find(
        item => item.id === completion.edgeBandStockId
      );

      if (!selectedEdgeBand) {
        return {
          success: false,
          message: 'Please select an edge band item from your inventory.'
        };
      }

      if (
        selectedEdgeBand.length <
        edgeBandLengthToDeduct
      ) {
        return {
          success: false,
          message:
            `Insufficient edge band stock. Required from workshop: ${edgeBandLengthToDeduct.toFixed(2)} m, available: ${selectedEdgeBand.length.toFixed(2)} m.`
        };
      }
    }

    // Prepare every change before writing, so a storage failure cannot leave
    // the in-memory inventory partially deducted.
    const updatedBoards = this.boardStock.map(board => ({ ...board }));
    const updatedEdgeBands = this.edgeBandStock.map(item => ({ ...item }));
    const timestamp = new Date().toISOString();
    let nextTransactionId = Date.now();
    const additions: StockTransaction[] = [];
    for (const { board, quantity } of boardDeductions) {
      const updated = updatedBoards.find(item => item.id === board.id)!;
      updated.quantity -= quantity;
    }
    for (const { board, quantity } of boardDeductions) {
      const saleId = String(nextTransactionId++);
      const saleAmount = Math.round(quantity * (board.unitCost ?? 0) * 100) / 100;
      additions.push({
        id: Number(saleId), saleId, stockCollection: 'boards', stockId: String(board.id),
        date: timestamp, reference, material: board.material + ' ' + board.thickness + 'mm',
        transactionType: 'sale', saleSource: 'project', customerName: 'Project ' + reference,
        saleAmount, quantity: -quantity, unit: 'boards',
        notes: 'Sold ' + quantity + ' board(s) for completed project ' + reference + ' at inventory unit cost.'
      });
    }

    if (selectedEdgeBand && edgeBandLengthToDeduct > 0) {
      const updated = updatedEdgeBands.find(item => item.id === selectedEdgeBand!.id)!;
      updated.length = Math.max(0, updated.length - edgeBandLengthToDeduct);
      const edgeBandSaleAmount = Math.round(edgeBandLengthToDeduct * (selectedEdgeBand.unitCost ?? 0) * 100) / 100;
      additions.push({
        id: nextTransactionId++, date: timestamp, reference,
        material: `${selectedEdgeBand.type} ${selectedEdgeBand.colour} ${selectedEdgeBand.thickness}mm`,
        transactionType: 'sale', saleSource: 'project', customerName: `Project ${reference}`,
        saleAmount: edgeBandSaleAmount, quantity: -edgeBandLengthToDeduct, unit: 'm',
        saleId: String(nextTransactionId - 1), stockCollection: 'edgeBands', stockId: String(selectedEdgeBand.id),
        notes: `Sold ${edgeBandLengthToDeduct.toFixed(2)} metres of edge band for completed project ${reference} at inventory unit cost.` +
          (selectedEdgeBand.colourCode ? ` Colour code: ${selectedEdgeBand.colourCode}.` : '')
      });
    }
    const updatedTransactions = [...additions, ...this.transactions];
    const updatedCompletedProjects = [...this.completedProjects, reference];
    const entries: [string, string][] = [
      [this.boardStorageKey, JSON.stringify(updatedBoards)],
      [this.edgeBandStorageKey, JSON.stringify(updatedEdgeBands)],
      [this.transactionStorageKey, JSON.stringify(updatedTransactions)],
      [this.completedProjectsKey, JSON.stringify(updatedCompletedProjects)]
    ];
    const previousValues = entries.map(([key]) => [key, localStorage.getItem(key)] as const);

    try {
      for (const [key, value] of entries) localStorage.setItem(key, value);
    } catch (error) {
      for (const [key, value] of previousValues) {
        try {
          if (value === null) localStorage.removeItem(key);
          else localStorage.setItem(key, value);
        } catch { /* Keep attempting to restore the remaining keys. */ }
      }
      console.error('Could not save project completion:', error);
      return {
        success: false,
        message: 'Unable to save project completion. No stock was deducted. Check browser storage and try again.'
      };
    }

    try {
      await this.cloudData.commitProjectCompletion({
        projectReference: reference,
        boardDeductions: boardDeductions.map(({ board, quantity }) => ({ id: board.id, quantity })),
        edgeBandDeduction: selectedEdgeBand && edgeBandLengthToDeduct > 0
          ? { id: selectedEdgeBand.id, length: edgeBandLengthToDeduct }
          : null,
        transactions: additions,
        completedAt: timestamp,
      });
    } catch (error) {
      for (const [key, value] of previousValues) {
        try {
          if (value === null) localStorage.removeItem(key);
          else localStorage.setItem(key, value);
        } catch { /* Continue restoring the remaining keys. */ }
      }
      return {
        success: false,
        message: error instanceof Error
          ? error.message
          : 'The stock transaction could not be completed. No stock was deducted.'
      };
    }

    this.boardStock = updatedBoards;
    this.edgeBandStock = updatedEdgeBands;
    this.transactions = updatedTransactions;
    this.completedProjects = updatedCompletedProjects;
    return {
      success: true,
      message: 'Project completed successfully. Applicable stock deductions have been recorded.'
    };
}
  async sellBoardStock(id: number, quantity: number, unitPrice: number, customerName = ''): Promise<ProjectCompletionResult> {
    if (!this.companyAccess.role()) return { success: false, message: 'Sign in to record a sale.' };
    const board = this.boardStock.find(item => item.id === id);
    if (!board) return { success: false, message: 'The selected board could not be found.' };
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > board.quantity || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      return { success: false, message: 'Enter a valid board quantity and sale price.' };
    }
    return this.commitSale('board', board.id, quantity, unitPrice, customerName.trim(),
      `${board.boardCode || board.material} ${board.thickness}mm (${board.length} × ${board.width} mm)`, 'boards');
  }

  async sellEdgeBandStock(id: number, length: number, unitPrice: number, customerName = ''): Promise<ProjectCompletionResult> {
    if (!this.companyAccess.role()) return { success: false, message: 'Sign in to record a sale.' };
    const item = this.edgeBandStock.find(stock => stock.id === id);
    if (!item) return { success: false, message: 'The selected edge band could not be found.' };
    if (!Number.isFinite(length) || length <= 0 || length > item.length || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      return { success: false, message: 'Enter a valid edge band length and sale price.' };
    }
    return this.commitSale('edgeBand', item.id, length, unitPrice, customerName.trim(),
      `${item.edgeBandCode || item.type} ${item.colour} ${item.thickness}mm`, 'm');
  }

  private async commitSale(
    stockType: 'board' | 'edgeBand', stockId: number, quantity: number, unitPrice: number,
    customerName: string, material: string, unit: 'boards' | 'm'
  ): Promise<ProjectCompletionResult> {
    const timestamp = new Date().toISOString();
    const id = Date.now();
    const saleAmount = Math.round(quantity * unitPrice * 100) / 100;
    const transaction: StockTransaction & { saleAmount: number; customerName: string; saleId: string; stockCollection: 'boards' | 'edgeBands'; stockId: string } = {
      id,
      date: timestamp,
      reference: `SALE-${id}`,
      material,
      transactionType: 'sale',
      quantity: -quantity,
      unit,
      customerName,
      saleAmount,
      saleId: String(id),
      stockCollection: stockType === 'board' ? 'boards' : 'edgeBands',
      stockId: String(stockId),
      notes: 'Direct stock sale' + (customerName ? ' to ' + customerName : '') + '. ' + quantity + ' ' + (unit === 'boards' ? 'board(s)' : 'metres') + ' sold at GHS ' + unitPrice.toFixed(2) + ' per ' + (unit === 'boards' ? 'board' : 'metre') + '.'
    };

    try {
      await this.cloudData.commitInventorySale({ stockType, stockId, quantity, transactionRecord: transaction });
      if (stockType === 'board') {
        const board = this.boardStock.find(item => item.id === stockId)!;
        board.quantity -= quantity;
        this.saveBoards();
      } else {
        const edgeBand = this.edgeBandStock.find(item => item.id === stockId)!;
        edgeBand.length = Math.max(0, edgeBand.length - quantity);
        this.saveEdgeBands();
      }
      this.transactions.unshift(transaction);
      this.saveTransactions();
      this.dataRevision.update(revision => revision + 1);
      return { success: true, message: `Sale recorded: GHS ${saleAmount.toFixed(2)}. Stock and sales history have been updated.` };
    } catch (error) {
      return { success: false, message: error instanceof Error ? error.message : 'Could not record the sale. No stock was deducted.' };
    }
  }
  // =========================================
  // STOCK TRANSACTION HISTORY
  // =========================================

  private loadTransactions(): void {
    if (typeof window === 'undefined') return;

    try {
      const savedTransactions = localStorage.getItem(
        this.transactionStorageKey
      );

      this.transactions = savedTransactions
        ? JSON.parse(savedTransactions)
        : [];
    } catch {
      this.transactions = [];
    }
  }

  private saveTransactions(): void {
    if (typeof window === 'undefined') return;

    try {
      localStorage.setItem(
        this.transactionStorageKey,
        JSON.stringify(this.transactions)
      );
    } catch (error) {
      console.error('Could not save stock transactions:', error);
    }
  }

  private recordTransaction(
    transaction: Omit<StockTransaction, 'id' | 'date'>
  ): void {
    const newTransaction: StockTransaction = {
      ...transaction,
      id: Date.now(),
      date: new Date().toISOString()
    };

    this.transactions.unshift(newTransaction);
    this.saveTransactions();
    this.cloudData.persistListItem(this.transactionStorageKey, newTransaction);
  }

  getTransactions(): StockTransaction[] {
    return [...this.transactions];
  }

  deleteTransaction(id: number): void {
    if (!this.companyAccess.canManageInventory()) return;
    const exists = this.transactions.some(transaction => transaction.id === id);
    if (!exists) return;
    this.transactions = this.transactions.filter(transaction => transaction.id !== id);
    this.saveTransactions();
    this.cloudData.deleteListItem(this.transactionStorageKey, id);
  }

}
