import React, { useState } from 'react';
import { auth, db } from './firebase';
import { signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { setDoc, doc } from 'firebase/firestore';

const Login = () => {
  const [isRegistering, setIsRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      if (isRegistering) {
        // Create Auth Account
        const res = await createUserWithEmailAndPassword(auth, email, password);
        // Create Firestore Profile
        await setDoc(doc(db, "applicants", res.user.uid), {
          fullName,
          email,
          role: 'student', // Default role
          status: 'In Review',
          createdAt: new Date()
        });
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center font-sans">
      {/* BACKGROUND IMAGE WITH BLENDED OVERLAY */}
      <div 
        className="absolute inset-0 z-0 bg-cover bg-center transition-opacity duration-1000"
        style={{ backgroundImage: "url('https://images.unsplash.com/photo-1524178232363-1fb2b075b655?auto=format&fit=crop&q=80&w=2070')" }}
      >
        {/* Gradient Blend: Fades from solid white on the left to transparent on the right */}
        <div className="absolute inset-0 bg-gradient-to-r from-white via-white/80 to-transparent"></div>
      </div>

      {/* CONTENT LAYER */}
      <div className="relative z-10 w-full max-w-4xl px-8 flex flex-col md:flex-row items-center gap-12">
        <div className="flex-1 text-left">
          <h1 className="text-5xl font-extrabold text-blue-900 mb-4 leading-tight">
            Azania Paragon Institute
          </h1>
          <p className="text-2xl font-medium text-gray-700 italic">
            "Transforming Education for Africa"
          </p>
        </div>

        {/* LOGIN/REGISTRATION CARD */}
        <div className="w-full max-w-md bg-white p-8 rounded-2xl shadow-2xl border border-gray-100">
          <h2 className="text-2xl font-bold mb-6 text-center text-gray-800">
            {isRegistering ? 'Join the Revolution' : 'Welcome Back'}
          </h2>
          <form onSubmit={handleSubmit} className="space-y-4">
            {isRegistering && (
              <input 
                type="text" placeholder="Full Name" className="w-full p-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-blue-500 outline-none"
                onChange={(e) => setFullName(e.target.value)}
              />
            )}
            <input 
              type="email" placeholder="Email Address" className="w-full p-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-blue-500 outline-none"
              onChange={(e) => setEmail(e.target.value)}
            />
            <input 
              type="password" placeholder="Password" className="w-full p-3 rounded-lg border border-gray-300 focus:ring-2 focus:ring-blue-500 outline-none"
              onChange={(e) => setPassword(e.target.value)}
            />
            <button className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-3 rounded-lg transition duration-300">
              {isRegistering ? 'Register' : 'Enter Gateway'}
            </button>
          </form>
          <p className="mt-6 text-center text-sm text-gray-500">
            {isRegistering ? 'Already have an account?' : 'New here?'}
            <button 
              onClick={() => setIsRegistering(!isRegistering)}
              className="ml-2 text-blue-600 font-bold hover:underline"
            >
              {isRegistering ? 'Login' : 'Create Account'}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
};

export default Login;