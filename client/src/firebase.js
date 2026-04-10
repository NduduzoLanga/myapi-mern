import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import { getAnalytics } from "firebase/analytics";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyD3leoo6MtBFOwirhlMj_57CEXOr3irmj4",
  authDomain: "api-admissions.firebaseapp.com",
  projectId: "api-admissions",
  storageBucket: "api-admissions.firebasestorage.app",
  messagingSenderId: "379901376585",
  appId: "1:379901376585:web:f095298a627ae127472798",
  measurementId: "G-RYP4KHE8ER"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize and Export services for Azania Paragon Institute
export const db = getFirestore(app);
export const storage = getStorage(app);
export const auth = getAuth(app);
export const analytics = typeof window !== 'undefined' ? getAnalytics(app) : null;

export default app;