import React, { useState } from 'react';
// 1. Import Firebase tools
import { db } from './firebase'; 
import { doc, setDoc } from 'firebase/firestore';

const AdmissionsForm = ({ onClose }) => {
  const [formData, setFormData] = useState({
    studentId: '',
    fullName: '',
    email: '',
    course: ''
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);

    // Construct the object to match your Firestore structure
    const newApplicant = {
      fullName: formData.fullName,
      studentId: formData.studentId,
      email: formData.email,
      course: formData.course,
      status: "In Review", // Default status for the dashboard
      requestedAmount: 0,   // Placeholder for Financial Aid view
      submittedAt: new Date().toISOString()
    };

    try {
      // 2. Use setDoc to use the Student ID as the Document Name
      // This makes it easy for your App.jsx to find the user later
      await setDoc(doc(db, "applicants", formData.studentId), newApplicant);
      
      alert('Student successfully added to the API Firebase database!');
      
      // Clear form
      setFormData({ studentId: '', fullName: '', email: '', course: '' });
      
      // Close the form if the prop is provided
      if (onClose) onClose();
      
    } catch (err) {
      console.error("Firebase Submission Error:", err);
      alert('Error saving to Firebase. Check your console for details.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="p-8 bg-white shadow-2xl rounded-[2rem] border border-gray-100 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="mb-6">
        <span className="text-[10px] font-black text-orange-500 uppercase tracking-[0.4em] mb-2 block">Administration</span>
        <h2 className="text-2xl font-black text-black tracking-tight">New Student Registration</h2>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1">
          <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest ml-2">ID Number / Passport</label>
          <input 
            className="w-full p-4 bg-gray-50 border-none rounded-2xl text-xs font-bold focus:ring-2 focus:ring-orange-500/20 transition-all" 
            placeholder="e.g. A445871-003" 
            onChange={(e) => setFormData({...formData, studentId: e.target.value})}
            value={formData.studentId}
            required 
          />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest ml-2">Full Names</label>
          <input 
            className="w-full p-4 bg-gray-50 border-none rounded-2xl text-xs font-bold focus:ring-2 focus:ring-orange-500/20 transition-all" 
            placeholder="Enter full name" 
            onChange={(e) => setFormData({...formData, fullName: e.target.value})}
            value={formData.fullName}
            required 
          />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest ml-2">Email Address</label>
          <input 
            className="w-full p-4 bg-gray-50 border-none rounded-2xl text-xs font-bold focus:ring-2 focus:ring-orange-500/20 transition-all" 
            placeholder="learner@api.ac.za" 
            type="email"
            onChange={(e) => setFormData({...formData, email: e.target.value})}
            value={formData.email}
            required 
          />
        </div>

        <div className="space-y-1">
          <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest ml-2">Assigned Course</label>
          <input 
            className="w-full p-4 bg-gray-50 border-none rounded-2xl text-xs font-bold focus:ring-2 focus:ring-orange-500/20 transition-all" 
            placeholder="e.g. End User Computing L1" 
            onChange={(e) => setFormData({...formData, course: e.target.value})}
            value={formData.course}
            required 
          />
        </div>

        <button 
          type="submit" 
          disabled={isSubmitting}
          className="w-full mt-4 bg-black text-white p-5 rounded-2xl font-black text-[10px] uppercase tracking-[0.2em] shadow-xl hover:bg-orange-500 transition-all disabled:opacity-50"
        >
          {isSubmitting ? 'Registering...' : 'Complete Registration'}
        </button>
      </form>
    </div>
  );
};

export default AdmissionsForm;