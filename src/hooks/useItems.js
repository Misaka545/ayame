import { useEffect, useState } from 'react';
import { collection, onSnapshot, doc, setDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { prepareItemForSave } from '../lib/items';

const EMPTY = [];

/**
 * Live list of the signed-in user's entries from Firestore, plus write helpers.
 * Data is tagged with the uid it belongs to, so switching accounts never shows
 * the previous account's items while the new snapshot loads.
 */
export function useItems(user, { alert }) {
  const [state, setState] = useState({ uid: null, items: EMPTY, loaded: false });
  const uid = user?.uid ?? null;

  useEffect(() => {
    if (!uid) return;
    return onSnapshot(
      collection(db, 'users', uid, 'items'),
      (snapshot) => {
        const items = snapshot.docs.map((d) => ({ ...d.data(), id: d.data().id || d.id }));
        setState({ uid, items, loaded: true });
      },
      (error) => {
        console.error('Firestore error:', error);
        alert('Error connecting to database. Please make sure Firestore is initialized and rules allow read/write.');
        setState((s) => ({ uid, items: s.uid === uid ? s.items : EMPTY, loaded: true }));
      }
    );
  }, [uid, alert]);

  const isCurrent = uid !== null && state.uid === uid;
  const items = isCurrent ? state.items : EMPTY;
  const loading = uid !== null && !(isCurrent && state.loaded);

  const itemRef = (id) => doc(db, 'users', uid, 'items', String(id));

  const addItem = async (newItem) => {
    if (!uid) return;
    try {
      await setDoc(itemRef(newItem.id), prepareItemForSave(newItem, null));
    } catch (e) {
      console.error('Error adding document:', e);
      alert('Could not save this entry. If you attached a large cover image, try a smaller one.', 'Save Error');
    }
  };

  const updateItem = async (updated) => {
    if (!uid) return;
    try {
      const prev = items.find((i) => i.id === updated.id) || null;
      await setDoc(itemRef(updated.id), prepareItemForSave(updated, prev));
    } catch (e) {
      console.error('Error updating document:', e);
      alert('Could not save your changes. Please try again.', 'Save Error');
    }
  };

  const deleteItem = async (id) => {
    if (!uid) return;
    try {
      await deleteDoc(itemRef(id));
    } catch (e) {
      console.error('Error deleting document:', e);
      alert('Could not delete this entry. Please try again.', 'Delete Error');
    }
  };

  // Writes already-sanitized entries; throws so the caller can report failure.
  const importItems = async (validItems) => {
    if (!uid) return;
    // Firestore batches allow up to 500 writes; stay safely below that.
    for (let i = 0; i < validItems.length; i += 400) {
      const batch = writeBatch(db);
      for (const item of validItems.slice(i, i + 400)) {
        batch.set(itemRef(item.id), item);
      }
      await batch.commit();
    }
  };

  return { items, loading, addItem, updateItem, deleteItem, importItems };
}
