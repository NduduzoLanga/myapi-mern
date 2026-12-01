import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import { getAuth, GoogleAuthProvider } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyA_6wk6vpUs_Vb0NqNn7UO9B7rUosWaLFU",
  authDomain: "azania2025-2y45g8.firebaseapp.com",
  projectId: "azania2025-2y45g8",
  storageBucket: "azania2025-2y45g8.firebasestorage.app",
  messagingSenderId: "794131477507",
  appId: "1:794131477507:web:0208b1975168716a9c4a36",
  measurementId: "G-9QN28ZYD0C"
};

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app);
export const storage = getStorage(app);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

export default app;