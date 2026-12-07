import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Firebase web configuration identifies the project; data access is protected by Auth and Firestore Rules.
const firebaseConfig = {
  apiKey: 'AIzaSyCvUSSv9SwUTYAVZ0tpWgDyJWBlRlrbBMU',
  authDomain: 'one-luxury-interior-2b700.firebaseapp.com',
  projectId: 'one-luxury-interior-2b700',
  storageBucket: 'one-luxury-interior-2b700.firebasestorage.app',
  messagingSenderId: '243654309326',
  appId: '1:243654309326:web:38bb2794fcf0db69d6e79f',
  measurementId: 'G-06MVRWYB8X',
};

export const firebaseApp = initializeApp(firebaseConfig);
export const firebaseAuth = getAuth(firebaseApp);
export const firestore = getFirestore(firebaseApp);
