import React from 'react';

const Navbar = () => {
  return (
    <nav className="bg-white border-b border-gray-200 px-8 py-4 flex justify-between items-center">
      {/* Logo Area */}
      <div className="flex items-center gap-2">
        <div className="w-10 h-10 bg-gray-100 rounded-full flex items-center justify-center">
          <span className="text-xs font-bold text-gray-400">LOGO</span>
        </div>
      </div>

      {/* Links */}
      <div className="flex items-center gap-8 text-sm font-medium text-gray-600">
        <a href="#" className="border-b-2 border-api-olive pb-1 text-gray-900">Home</a>
        <div className="flex items-center gap-1 cursor-pointer hover:text-api-olive transition-colors">
          <span>myLearning</span>
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
          </svg>
        </div>
        {/* Profile Circle */}
        <div className="w-8 h-8 bg-gray-200 rounded-full flex items-center justify-center text-xs text-gray-500">
          TA
        </div>
      </div>
    </nav>
  );
};

export default Navbar;