import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyBRDqevuEAndoJV0LkMGRax-vx-nEfVg4o",
  authDomain: "private-chatter-8df3e.firebaseapp.com",
  projectId: "private-chatter-8df3e",
  storageBucket: "private-chatter-8df3e.firebasestorage.app",
  messagingSenderId: "809243142308",
  appId: "1:809243142308:web:6c4b5fd48372ff80e35e31",
  measurementId: "G-H0K54BXYZT",
  databaseURL: "https://private-chatter-8df3e-default-rtdb.firebaseio.com"
};

// Initialize Firebase
export const app = initializeApp(firebaseConfig);
export const db = getDatabase(app);
export const auth = getAuth(app);
