import { Injectable, NgZone, inject, signal } from '@angular/core';
import type { DocumentReference } from 'firebase/firestore';
import type { StockTransaction } from './inventory.service';
import { companyId } from './company-access.service';

type ListCollection = {
  collection: string;
  id: (item: any) => string;
  toDocument?: (item: any) => Record<string, unknown>;
  fromDocument?: (item: Record<string, unknown>) => any;
};

const listCollections: Record<string, ListCollection> = {
  sketchcut_saved_projects: { collection: 'projects', id: item => String(item.id) },
  sketchcut_board_inventory: { collection: 'boards', id: item => String(item.id) },
  sketchcut_edge_band_inventory: { collection: 'edgeBands', id: item => String(item.id) },
  sketchcut_stock_transactions: { collection: 'transactions', id: item => String(item.id) },
  sketchcut_completed_projects: {
    collection: 'completedProjects',
    id: item => encodeURIComponent(String(item)),
    toDocument: item => ({ projectReference: String(item) }),
    fromDocument: item => String(item['projectReference'] ?? ''),
  },
};

const singleDocuments: Record<string, { collection: string; document: (userId: string) => string }> = {
  sketchcut_app_settings: { collection: 'settings', document: (_userId: string) => 'preferences' },
  sketchcut_current_optimization: { collection: 'userWorkspace', document: (userId: string) => userId },
};

const allLocalKeys = [...Object.keys(listCollections), ...Object.keys(singleDocuments)];
const metadataDocument = 'metadata/appData';
const pendingKey = (userId: string) => `one_luxury_firestore_pending_${userId}`;
const pendingDocumentsKey = (userId: string) => `one_luxury_firestore_pending_docs_${userId}`;
type PendingDocumentWrite = { collection: string; id: string; data: Record<string, unknown> | null };

@Injectable({ providedIn: 'root' })
export class FirestoreUserDataService {
  readonly syncState = signal<'local' | 'syncing' | 'ready' | 'error'>('local');
  readonly syncError = signal('');
  readonly dataRevision = signal(0);
  private readonly zone = inject(NgZone);
  private userId: string | null = null;
  private readonly writeQueues = new Map<string, Promise<void>>();
  private readonly realtimeStops: Array<() => void> = [];

  async flushPendingWrites(): Promise<void> {
    const userId = this.userId;
    if (!userId) throw new Error('No active company session is available.');
    await this.writeQueues.get(userId);
    await this.flushPending(userId);
  }

  async commitProjectCompletion(input: {
    projectReference: string;
    boardDeductions: Array<{ id: number; quantity: number }>;
    edgeBandDeduction: { id: number; length: number } | null;
    transactions: StockTransaction[];
    completedAt: string;
  }): Promise<void> {
    if (!this.userId) throw new Error('No active company session is available.');
    await this.flushPendingWrites();
    const { firestore, doc, runTransaction } = await this.firebaseApi();
    const boardRefs = input.boardDeductions.map(item => {
      const sale = input.transactions.find(transaction =>
        transaction.stockCollection === 'boards' && transaction.stockId === String(item.id) && transaction.saleId
      );
      if (!sale?.saleId) throw new Error('Board sale record is missing for this project deduction.');
      return {
        quantity: item.quantity,
        saleId: sale.saleId,
        reference: doc(firestore, 'companies', companyId, 'boards', String(item.id)),
      };
    });
    const edgeSale = input.edgeBandDeduction
      ? input.transactions.find(transaction =>
          transaction.stockCollection === 'edgeBands'
          && transaction.stockId === String(input.edgeBandDeduction!.id)
          && transaction.saleId
        )
      : undefined;
    if (input.edgeBandDeduction && !edgeSale?.saleId) {
      throw new Error('Edge band sale record is missing for this project deduction.');
    }
    const edgeReference = input.edgeBandDeduction
      ? doc(firestore, 'companies', companyId, 'edgeBands', String(input.edgeBandDeduction.id))
      : null;
    const markerId = encodeURIComponent(input.projectReference);
    const markerRef = doc(firestore, 'companies', companyId, 'completedProjects', markerId);
    const transactionRefs = input.transactions.map(item => ({
      reference: doc(firestore, 'companies', companyId, 'transactions', String(item['id'])),
      data: item,
    }));

    await runTransaction(firestore, async transaction => {
      const marker = await transaction.get(markerRef);
      if (marker.exists()) throw new Error('This project has already been completed and its stock deducted.');

      const boardSnapshots = await Promise.all(boardRefs.map(board => transaction.get(board.reference)));
      const edgeSnapshot = edgeReference ? await transaction.get(edgeReference) : null;

      for (let index = 0; index < boardRefs.length; index++) {
        const board = boardRefs[index];
        const snapshot = boardSnapshots[index];
        const available = Number(snapshot.data()?.['quantity'] ?? 0);
        if (!snapshot.exists() || available < board.quantity) {
          throw new Error('Board stock changed or is insufficient. Refresh inventory and try again.');
        }
      }
      if (input.edgeBandDeduction) {
        const available = Number(edgeSnapshot?.data()?.['length'] ?? 0);
        if (!edgeSnapshot?.exists() || available < input.edgeBandDeduction.length) {
          throw new Error('Edge band stock changed or is insufficient. Refresh inventory and try again.');
        }
      }

      boardRefs.forEach((board, index) => {
        const available = Number(boardSnapshots[index].data()?.['quantity'] ?? 0);
        transaction.update(board.reference, { quantity: available - board.quantity, lastSaleTransactionId: board.saleId });
      });
      if (edgeReference && edgeSnapshot && input.edgeBandDeduction) {
        const available = Number(edgeSnapshot.data()?.['length'] ?? 0);
        transaction.update(edgeReference, { length: Math.max(0, available - input.edgeBandDeduction.length), lastSaleTransactionId: edgeSale!.saleId });
      }
      for (const item of transactionRefs) transaction.set(item.reference, item.data);
      transaction.set(markerRef, {
        projectReference: input.projectReference,
        completedAt: input.completedAt,
      });
    });
    this.syncState.set('ready');
    this.syncError.set('');
  }

  async commitInventorySale(input: {
    stockType: 'board' | 'edgeBand';
    stockId: number;
    quantity: number;
    transactionRecord: StockTransaction & { saleAmount: number; customerName: string };
  }): Promise<void> {
    if (!this.userId) throw new Error('No active company session is available.');
    await this.flushPendingWrites();
    const { firestore, doc, runTransaction } = await this.firebaseApi();
    const collectionName = input.stockType === 'board' ? 'boards' : 'edgeBands';
    const quantityField = input.stockType === 'board' ? 'quantity' : 'length';
    const stockRef = doc(firestore, 'companies', companyId, collectionName, String(input.stockId));
    const saleRef = doc(firestore, 'companies', companyId, 'transactions', String(input.transactionRecord.id));

    await runTransaction(firestore, async transaction => {
      const stockSnapshot = await transaction.get(stockRef);
      const saleSnapshot = await transaction.get(saleRef);
      if (!stockSnapshot.exists()) throw new Error('The selected stock item no longer exists. Refresh inventory and try again.');
      if (saleSnapshot.exists()) throw new Error('This sale reference already exists. Please submit again.');
      const available = Number(stockSnapshot.data()?.[quantityField] ?? 0);
      if (!Number.isFinite(available) || available < input.quantity) {
        throw new Error('There is not enough stock for this sale. Refresh inventory and try again.');
      }
      transaction.update(stockRef, { [quantityField]: available - input.quantity, lastSaleTransactionId: String(input.transactionRecord.id) });
      transaction.set(saleRef, input.transactionRecord);
    });

    this.syncState.set('ready');
    this.syncError.set('');
    this.dataRevision.update(revision => revision + 1);
  }
  async initializeForUser(userId: string): Promise<void> {
    this.stopRealtime();
    this.userId = userId;
    this.syncState.set('syncing');
    this.syncError.set('');

    try {
      const api = await this.firebaseApi();
      const metadataRef = await this.userDocument(metadataDocument);
      const metadata = await api.getDoc(metadataRef);

      if (!metadata.exists()) {
        // First sign-in imports existing browser data once, without overwriting it.
        await this.uploadLocalData();
        await api.writeBatch(api.firestore).set(metadataRef, {
          schemaVersion: 1,
          initializedAt: new Date().toISOString(),
        }).commit();
        localStorage.removeItem(pendingKey(userId));
        localStorage.removeItem(pendingDocumentsKey(userId));
      } else {
        await this.flushPending(userId);
        await this.restoreCloudData();
      }

      this.syncState.set('ready');
      await this.startRealtimeSync(userId);
    } catch (error) {
      this.syncState.set('error');
      this.syncError.set('Cloud sync is unavailable. Your browser data is still saved locally.');
      console.error('Could not initialize this user’s Firestore data:', error);
    }
  }

  stopRealtime(): void {
    while (this.realtimeStops.length) this.realtimeStops.pop()?.();
  }

  private async startRealtimeSync(userId: string): Promise<void> {
    const api = await this.firebaseApi();
    for (const [localKey, descriptor] of Object.entries(listCollections)) {
      const reference = api.collection(api.firestore, 'companies', companyId, descriptor.collection);
      const stop = api.onSnapshot(reference, snapshot => {
        if (this.hasPendingListChanges(userId, localKey, descriptor.collection)) return;
        const items = snapshot.docs.map(item => descriptor.fromDocument ? descriptor.fromDocument(item.data()) : item.data());
        const serialized = JSON.stringify(items);
        if (localStorage.getItem(localKey) === serialized) return;
        this.zone.run(() => {
          localStorage.setItem(localKey, serialized);
          this.dataRevision.update(revision => revision + 1);
        });
      }, error => this.handleListenerError(error));
      this.realtimeStops.push(stop);
    }

    for (const [localKey, descriptor] of Object.entries(singleDocuments)) {
      const reference = api.doc(api.firestore, 'companies', companyId, descriptor.collection, descriptor.document(userId));
      const stop = api.onSnapshot(reference, snapshot => {
        if (this.hasPendingSingleChange(userId, localKey)) return;
        const serialized = snapshot.exists() && 'value' in snapshot.data()
          ? JSON.stringify(snapshot.data()['value'])
          : null;
        if (localStorage.getItem(localKey) === serialized) return;
        this.zone.run(() => {
          if (serialized === null) localStorage.removeItem(localKey);
          else localStorage.setItem(localKey, serialized);
          this.dataRevision.update(revision => revision + 1);
        });
      }, error => this.handleListenerError(error));
      this.realtimeStops.push(stop);
    }
  }

  private hasPendingListChanges(userId: string, localKey: string, collectionName: string): boolean {
    const snapshots = JSON.parse(localStorage.getItem(pendingKey(userId)) ?? '{}') as Record<string, string | null>;
    if (localKey in snapshots) return true;
    const operations = JSON.parse(localStorage.getItem(pendingDocumentsKey(userId)) ?? '[]') as PendingDocumentWrite[];
    return operations.some(operation => operation.collection === collectionName);
  }

  private hasPendingSingleChange(userId: string, localKey: string): boolean {
    const pending = JSON.parse(localStorage.getItem(pendingKey(userId)) ?? '{}') as Record<string, string | null>;
    return localKey in pending;
  }

  private handleListenerError(error: unknown): void {
    this.zone.run(() => {
      this.syncState.set('error');
      this.syncError.set('Live cloud updates are unavailable. Check your connection and Firestore permissions.');
    });
    console.error('Firestore live updates stopped:', error);
  }

  persistLocalValue(key: string, serializedValue: string | null): void {
    if (!this.userId) return;
    const userId = this.userId;
    this.syncState.set('syncing');
    this.syncError.set('');
    try {
      const storageKey = pendingKey(userId);
      const pending = JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Record<string, string | null>;
      pending[key] = serializedValue;
      localStorage.setItem(storageKey, JSON.stringify(pending));
    } catch (error) {
      this.syncState.set('error');
      this.syncError.set('Could not queue a cloud save. Your data remains in browser storage.');
      console.error(`Could not queue ${key} for Firestore:`, error);
      return;
    }

    this.schedulePendingSync(userId);
  }

  persistListItem(localKey: string, item: any): void {
    this.queueDocumentWrite(localKey, item, false);
  }

  deleteListItem(localKey: string, itemOrId: any): void {
    this.queueDocumentWrite(localKey, itemOrId, true);
  }

  private queueDocumentWrite(localKey: string, itemOrId: any, remove: boolean): void {
    const userId = this.userId;
    const descriptor = listCollections[localKey];
    if (!userId || !descriptor) return;
    try {
      const storageKey = pendingDocumentsKey(userId);
      const pending = JSON.parse(localStorage.getItem(storageKey) ?? '[]') as PendingDocumentWrite[];
      const documentId = remove && (typeof itemOrId !== 'object' || itemOrId === null)
        ? descriptor.collection === 'completedProjects' ? encodeURIComponent(String(itemOrId)) : String(itemOrId)
        : descriptor.id(itemOrId);
      const operation: PendingDocumentWrite = {
        collection: descriptor.collection,
        id: documentId,
        data: remove ? null : descriptor.toDocument ? descriptor.toDocument(itemOrId) : itemOrId,
      };
      const remaining = pending.filter(item => item.collection !== operation.collection || item.id !== operation.id);
      remaining.push(operation);
      localStorage.setItem(storageKey, JSON.stringify(remaining));
    } catch (error) {
      this.syncState.set('error');
      this.syncError.set('Could not queue a cloud save. Your browser data remains saved locally.');
      console.error(`Could not queue ${localKey} document write:`, error);
      return;
    }
    this.syncState.set('syncing');
    this.syncError.set('');
    this.schedulePendingSync(userId);
  }

  private schedulePendingSync(userId: string): void {
    const current = this.writeQueues.get(userId) ?? Promise.resolve();
    const next = current.then(async () => {
      await this.flushPending(userId);
      this.syncState.set('ready');
      this.syncError.set('');
    }).catch(error => {
      this.syncState.set('error');
      this.syncError.set('Cloud sync failed. Pending changes are saved locally and will retry on next sign-in.');
      console.error('Could not sync queued Firestore data:', error);
    });
    this.writeQueues.set(userId, next);
  }

  private async flushPending(userId: string): Promise<void> {
    const storageKey = pendingKey(userId);
    const pending = JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Record<string, string | null>;
    for (const [key, serializedValue] of Object.entries(pending)) {
      await this.persistValueForUser(userId, key, serializedValue);
      const latest = JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Record<string, string | null>;
      if (latest[key] === serializedValue) delete latest[key];
      if (Object.keys(latest).length) localStorage.setItem(storageKey, JSON.stringify(latest));
      else localStorage.removeItem(storageKey);
    }
    await this.flushPendingDocumentWrites(userId);
  }

  private async flushPendingDocumentWrites(userId: string): Promise<void> {
    const storageKey = pendingDocumentsKey(userId);
    const pending = JSON.parse(localStorage.getItem(storageKey) ?? '[]') as PendingDocumentWrite[];
    for (const operation of pending) {
      const { firestore, doc, setDoc, deleteDoc } = await this.firebaseApi();
      const reference = doc(firestore, 'companies', companyId, operation.collection, operation.id);
      if (operation.data === null) await deleteDoc(reference);
      else await setDoc(reference, operation.data);

      const latest = JSON.parse(localStorage.getItem(storageKey) ?? '[]') as PendingDocumentWrite[];
      const operationJson = JSON.stringify(operation);
      const index = latest.findIndex(item => JSON.stringify(item) === operationJson);
      if (index >= 0) latest.splice(index, 1);
      if (latest.length) localStorage.setItem(storageKey, JSON.stringify(latest));
      else localStorage.removeItem(storageKey);
    }
  }

  private async persistValueForUser(userId: string, key: string, serializedValue: string | null): Promise<void> {
      const list = listCollections[key];
      if (list) {
        const items = serializedValue ? JSON.parse(serializedValue) : [];
        if (!Array.isArray(items)) throw new Error(`Invalid local data for ${key}`);
        await this.replaceCollection(list, items);
      } else {
        const single = singleDocuments[key];
        if (!single) return;
        const api = await this.firebaseApi();
        const reference = await this.userDocument(`${single.collection}/${single.document(userId)}`);
        if (serializedValue === null) await api.deleteDoc(reference);
        else await api.writeBatch(api.firestore).set(reference, { value: JSON.parse(serializedValue) }).commit();
      }
  }

  private async uploadLocalData(): Promise<void> {
    for (const key of allLocalKeys) {
      const value = typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
      const list = listCollections[key];
      if (list) {
        const items: unknown = value ? JSON.parse(value) : [];
        if (!Array.isArray(items)) throw new Error(`Invalid local data for ${key}`);
        await this.replaceCollection(list, items);
      } else {
        const single = singleDocuments[key];
        if (!single || value === null) continue;
        const api = await this.firebaseApi();
        const reference = await this.userDocument(`${single.collection}/${single.document(this.userId!)}`);
        await api.writeBatch(api.firestore).set(reference, { value: JSON.parse(value) }).commit();
      }
    }
  }

  private async restoreCloudData(): Promise<void> {
    for (const key of allLocalKeys) {
      const list = listCollections[key];
      if (list) {
        const api = await this.firebaseApi();
        const snapshot = await api.getDocs(api.collection(api.firestore, 'companies', companyId, list.collection));
        const items = snapshot.docs.map(item => list.fromDocument ? list.fromDocument(item.data()) : item.data());
        localStorage.setItem(key, JSON.stringify(items));
      } else {
        const single = singleDocuments[key];
        if (!single) continue;
        const api = await this.firebaseApi();
        const snapshot = await api.getDoc(await this.userDocument(`${single.collection}/${single.document(this.userId!)}`));
        if (snapshot.exists() && 'value' in snapshot.data()) {
          localStorage.setItem(key, JSON.stringify(snapshot.data()['value']));
        } else {
          localStorage.removeItem(key);
        }
      }
    }
  }

  private async replaceCollection(
    descriptor: ListCollection,
    items: any[],
  ): Promise<void> {
    const api = await this.firebaseApi();
    const collectionRef = api.collection(api.firestore, 'companies', companyId, descriptor.collection);
    const existing = await api.getDocs(collectionRef);
    const nextIds = new Set(items.map(descriptor.id));
    const operations = [
      ...existing.docs.filter(item => !nextIds.has(item.id)).map(item => ({ reference: item.ref, data: null as any })),
      ...items.map(item => ({ reference: api.doc(collectionRef, descriptor.id(item)), data: descriptor.toDocument ? descriptor.toDocument(item) : item })),
    ];

    for (let index = 0; index < operations.length; index += 450) {
      const batch = api.writeBatch(api.firestore);
      for (const operation of operations.slice(index, index + 450)) {
        if (operation.data === null) batch.delete(operation.reference);
        else batch.set(operation.reference, operation.data);
      }
      await batch.commit();
    }
  }

  private async userDocument(path: string): Promise<DocumentReference> {
    if (!this.userId) throw new Error('No signed-in user is available for Firestore access.');
    const { firestore, doc } = await this.firebaseApi();
    return doc(firestore, 'companies', companyId, ...path.split('/'));
  }

  private async firebaseApi() {
    const [firestoreApi, firebaseModule] = await Promise.all([
      import('firebase/firestore'),
      import('../firebase/firebase'),
    ]);
    return { ...firestoreApi, firestore: firebaseModule.firestore };
  }
}
