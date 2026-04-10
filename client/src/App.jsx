import React, { useState, useEffect } from 'react';
import { 
  LayoutGrid, FileText, Landmark, BookOpen, Send, User, Settings, LogOut, 
  ExternalLink, Eye, Upload, CheckCircle, AlertCircle, Clock, Download, Lock, Plus, Share2,
  GraduationCap, Calendar, CreditCard, ClipboardCheck, Award
} from 'lucide-react';

// --- FIREBASE IMPORTS ---
import { db, auth, storage } from './firebase'; 
import { doc, updateDoc, onSnapshot, arrayUnion, collection, setDoc } from 'firebase/firestore';
import { onAuthStateChanged, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';

function App() {
  const [user, setUser] = useState(null);
  const [data, setData] = useState(null);
  const [activeTab, setActiveTab] = useState('Dashboard');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (!currentUser) {
        setLoading(false);
        setData(null);
      }
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!user) return;
    
    // DYNAMIC FETCH: Pulls data for the specific logged-in UID
    const docRef = doc(db, "applicants", user.uid);
    const unsubscribeData = onSnapshot(docRef, (docSnap) => {
      if (docSnap.exists()) {
        setData(docSnap.data());
      }
      setLoading(false);
    });

    return () => unsubscribeData();
  }, [user]);

  const handleFileUpload = async (file, category) => {
    if (!file || !user) return;
    setUploading(true);
    try {
      const fileRef = ref(storage, `applicants/${user.uid}/${category}/${file.name}`);
      const uploadTask = await uploadBytes(fileRef, file);
      const downloadURL = await getDownloadURL(uploadTask.ref);
      const docRef = doc(db, "applicants", user.uid);
      
      if (category === 'photoURL') {
        await updateDoc(docRef, { photoURL: downloadURL });
      } else {
        await updateDoc(docRef, {
          [`documents.${category}.url`]: downloadURL,
          [`documents.${category}.status`]: "Done",
          [`documents.${category}.lastUpdated`]: new Date().toISOString()
        });
      }
      alert(`Successfully updated ${category}`);
    } catch (error) {
      console.error(error);
      alert("Upload failed.");
    } finally {
      setUploading(false);
    }
  };

  if (loading) return <LoadingScreen />;
  if (!user) return <AuthGateway />;

  const isAdmin = data?.role === 'admin';

  const renderContent = () => {
    switch (activeTab) {
      case 'Dashboard': return <DashboardView data={data} />;
      case 'Financial Aid': return <FinancialView data={data} onUpload={handleFileUpload} uploading={uploading} />;
      case 'myDocuments': return <DocumentsView data={data} onUpload={handleFileUpload} uploading={uploading} />;
      case 'myLearning': return <LearningView />;
      case 'Support Form': return <SupportView data={data} userUid={user.uid} />;
      case 'Profile': return <ProfileView data={data} onUpload={handleFileUpload} uploading={uploading} />;
      case 'myBlog': return <BlogView />;
      case 'Admin Panel': return isAdmin ? <AdminDashboard /> : <DashboardView data={data} />;
      default: return <DashboardView data={data} />;
    }
  };

  return (
    <div className="flex min-h-screen bg-[#FDFDFD] text-slate-900 font-sans">
      <aside className="w-72 bg-white border-r border-gray-100 flex flex-col sticky top-0 h-screen z-50">
        <div className="p-8 flex flex-col items-center">
            <img src="https://www.dropbox.com/scl/fi/866daelnoyw0atnc4ixe6/image_1769635380395-Photoroom.png?rlkey=456bqwvy7bqep2w6k5jybrr02&st=b93fa3vb&dl=1" alt="Logo" className="w-40 mb-6" />
        </div>
        <nav className="flex-1 overflow-y-auto">
          <SidebarItem icon={LayoutGrid} label="Dashboard" activeTab={activeTab} setActiveTab={setActiveTab} />
          <SidebarItem icon={GraduationCap} label="myLearning" activeTab={activeTab} setActiveTab={setActiveTab} />
          <SidebarItem icon={BookOpen} label="myDocuments" activeTab={activeTab} setActiveTab={setActiveTab} />
          <SidebarItem icon={Landmark} label="Financial Aid" activeTab={activeTab} setActiveTab={setActiveTab} />
          <SidebarItem icon={FileText} label="myBlog" activeTab={activeTab} setActiveTab={setActiveTab} />
          <SidebarItem icon={Send} label="Support Form" activeTab={activeTab} setActiveTab={setActiveTab} />
          <SidebarItem icon={User} label="Profile" activeTab={activeTab} setActiveTab={setActiveTab} />
          {isAdmin && (
            <div className="mt-8 pt-8 border-t border-gray-50">
              <span className="px-8 text-[8px] font-black text-orange-500 uppercase tracking-widest mb-4 block italic">Staff Tools</span>
              <SidebarItem icon={Settings} label="Admin Panel" activeTab={activeTab} setActiveTab={setActiveTab} />
            </div>
          )}
        </nav>
        <button onClick={() => signOut(auth)} className="m-6 p-4 text-[10px] font-black uppercase text-gray-400 hover:text-orange-500 flex items-center gap-3">
          <LogOut size={16} /> Logout
        </button>
      </aside>

      <main className="flex-1 p-12 max-w-7xl mx-auto">
        <header className="flex justify-between items-center mb-16">
          <div>
            <span className="text-[10px] font-black text-orange-500 uppercase tracking-[0.4em] mb-2 block">Portal / {activeTab}</span>
            <h1 className="text-3xl font-black text-black italic">{activeTab === 'Dashboard' ? `Sho, ${data?.fullName?.split(' ')[0] || 'Scholar'}!` : activeTab}</h1>
          </div>
          <div className="flex items-center gap-6 cursor-pointer group" onClick={() => setActiveTab('Profile')}>
            <div className="h-10 w-10 bg-black text-white rounded-full flex items-center justify-center border-2 border-orange-500 group-hover:scale-110 transition-transform overflow-hidden">
              {data?.photoURL ? <img src={data.photoURL} className="w-full h-full object-cover" /> : data?.fullName?.charAt(0)}
            </div>
            <div className="text-left">
              <span className="font-black text-[10px] uppercase tracking-widest block">{data?.studentId || 'PENDING'}</span>
              <span className="text-[8px] text-gray-400 font-bold uppercase italic text-orange-500">Azania Paragon Institute</span>
            </div>
          </div>
        </header>
        {renderContent()}
      </main>
    </div>
  );
}

// --- AUTH GATEWAY ---
const AuthGateway = () => {
  const [isRegistering, setIsRegistering] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [loading, setLoading] = useState(false);

  const handleAuth = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (isRegistering) {
        const res = await createUserWithEmailAndPassword(auth, email, password);
        await setDoc(doc(db, "applicants", res.user.uid), {
          fullName, email,
          studentId: `API-${Math.floor(1000 + Math.random() * 9000)}`,
          role: 'student', status: 'In Review', programName: 'End User Computing L1',
          faculty: 'Information Technology',
          createdAt: new Date().toISOString(),
          documents: {
            identityDocument: { status: "Required", url: null },
            proofOfAddress: { status: "Required", url: null },
            academicTranscript: { status: "Required", url: null }
          },
          financialAid: { awardedAmount: 0, requestedAmount: 0, status: "Pending" }
        });
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
    } catch (err) { alert(err.message); } finally { setLoading(false); }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center overflow-hidden">
      <div className="absolute inset-0 bg-cover bg-center" style={{ backgroundImage: "url('https://www.dropbox.com/scl/fi/qevln9zukjtiq6ewrrmmg/copilot_image_1760734404911.png?rlkey=pw7rsswyd0cx9kklvyn19hdyo&st=oyfs8rdw&dl=1')" }}>
        <div className="absolute inset-0 bg-gradient-to-r from-white via-white/95 to-transparent"></div>
      </div>
      <div className="relative z-10 w-full max-w-5xl px-12 flex flex-col md:flex-row items-center gap-16">
        <div className="flex-1 text-left">
          <img src="https://www.dropbox.com/scl/fi/866daelnoyw0atnc4ixe6/image_1769635380395-Photoroom.png?rlkey=456bqwvy7bqep2w6k5jybrr02&st=b93fa3vb&dl=1" alt="Logo" className="w-48 mb-8" />
          <h1 className="text-6xl font-black text-black leading-tight mb-4 italic underline decoration-orange-500 underline-offset-[12px]">Transforming <br/>Education for Africa.</h1>
          <p className="text-xl font-bold text-orange-500 uppercase tracking-widest mt-6">Azania Paragon Institute</p>
        </div>
        <div className="w-full max-w-md bg-white p-12 rounded-[4rem] shadow-2xl border border-gray-100">
          <form onSubmit={handleAuth} className="space-y-6">
            <h2 className="text-2xl font-black uppercase text-center italic mb-8">{isRegistering ? 'Scholar Registration' : 'Secure Entry'}</h2>
            {isRegistering && <input type="text" placeholder="Full Name" required className="w-full p-5 bg-gray-50 rounded-2xl text-[10px] font-black uppercase outline-none" onChange={(e) => setFullName(e.target.value)} />}
            <input type="email" placeholder="Email" required className="w-full p-5 bg-gray-50 rounded-2xl text-[10px] font-black uppercase outline-none" onChange={(e) => setEmail(e.target.value)} />
            <input type="password" placeholder="Password" required className="w-full p-5 bg-gray-50 rounded-2xl text-[10px] font-black uppercase outline-none" onChange={(e) => setPassword(e.target.value)} />
            <button disabled={loading} className="w-full p-6 bg-black text-white rounded-3xl font-black text-[10px] uppercase hover:bg-orange-500 transition-all shadow-xl">{loading ? 'Processing...' : (isRegistering ? 'Register as Scholar' : 'Authenticate')}</button>
          </form>
          <button onClick={() => setIsRegistering(!isRegistering)} className="w-full mt-8 text-[10px] font-black uppercase text-gray-400 hover:text-orange-500">{isRegistering ? 'Already a Scholar? Login' : 'Need Access? Create Account'}</button>
        </div>
      </div>
    </div>
  );
};

// --- CORE VIEWS ---
const DashboardView = ({ data }) => {
  if (!data) return null;
  const docEntries = data.documents ? Object.values(data.documents) : [];
  const completedDocs = docEntries.filter(doc => doc.status === "Done").length;
  const progressPercent = docEntries.length > 0 ? (completedDocs / docEntries.length) * 100 : 0;
  const isMissingDocs = docEntries.some(doc => doc.status === "In progress" || doc.status === "Required");

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div className="md:col-span-2 space-y-8 text-white">
        <div className={`p-12 rounded-[3.5rem] relative overflow-hidden shadow-2xl transition-colors duration-500 ${isMissingDocs ? 'bg-zinc-900 border-2 border-orange-500/30' : 'bg-black'}`}>
          <div className="relative z-10">
            <span className="text-[10px] font-black uppercase tracking-[0.3em] text-orange-500 mb-4 block italic">Current Status</span>
            <h2 className="text-5xl font-black mb-6 leading-tight">Your Application is<br/><span className={isMissingDocs ? "text-orange-500" : "text-white"}>{data.status || 'Under Review'}</span></h2>
            <p className="text-gray-400 font-medium max-w-md mb-10 leading-relaxed">
              {isMissingDocs ? `Attention: You have ${docEntries.length - completedDocs} pending document(s).` : `Solid work! Your application for the ${data.programName} course is being processed.`}
            </p>
            <div className="space-y-3">
              <div className="flex justify-between text-[10px] font-black uppercase tracking-widest">
                <span>Documentation Progress</span>
                <span className="text-orange-500">{Math.round(progressPercent)}%</span>
              </div>
              <div className="h-3 w-full bg-white/5 rounded-full overflow-hidden border border-white/10">
                <div className="h-full bg-orange-500 rounded-full transition-all duration-1000 ease-out" style={{ width: `${progressPercent}%` }}></div>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="space-y-8">
        {data.financialAid?.awardedAmount > 0 && (
          <div className="bg-orange-500 p-8 rounded-[3rem] text-black shadow-lg">
             <Landmark size={32} className="mb-4" />
             <h4 className="font-black text-xl uppercase leading-tight">Scholarship Awarded</h4>
             <p className="text-2xl font-black mt-2">R{data.financialAid.awardedAmount}</p>
          </div>
        )}
        <div className="bg-white border border-gray-100 p-8 rounded-[3rem] shadow-sm text-black">
           <h4 className="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-4">Quick Actions</h4>
           <button className="w-full p-4 bg-gray-50 rounded-2xl text-[10px] font-black uppercase text-left flex items-center gap-3 hover:bg-black hover:text-white transition-all">
             <Download size={16} /> Get Admission Letter
           </button>
        </div>
      </div>
    </div>
  );
};

const LearningView = () => (
  <div className="max-w-4xl space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
    <div className="bg-black p-12 rounded-[3.5rem] text-white flex flex-col md:flex-row justify-between items-center gap-8 shadow-2xl">
      <div className="space-y-4 text-center md:text-left">
        <h2 className="text-4xl font-black italic">myAPI Learn</h2>
        <p className="text-gray-400 text-sm max-w-xs uppercase font-bold tracking-wider">Access your specialized course and assignments via myAPI LMS.</p>
        <button className="px-8 py-4 bg-orange-500 text-black font-black text-[10px] uppercase tracking-widest rounded-2xl hover:scale-105 transition-transform flex items-center gap-2">Open LMS Portal <ExternalLink size={14}/></button>
      </div>
      <div className="w-32 h-32 bg-zinc-900 rounded-[2.5rem] flex items-center justify-center border-2 border-orange-500/30">
        <BookOpen size={48} className="text-orange-500" />
      </div>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      <FrozenLink icon={ClipboardCheck} label="Progress Report" />
      <FrozenLink icon={Calendar} label="Class Timetable" />
      <FrozenLink icon={CreditCard} label="Fee Statement" />
    </div>
  </div>
);

const FrozenLink = ({ icon: Icon, label }) => (
  <div className="p-8 bg-white border border-gray-100 rounded-[2.5rem] flex flex-col items-center gap-4 group opacity-60 grayscale cursor-not-allowed">
    <div className="p-4 bg-gray-50 rounded-2xl text-gray-300"><Icon size={24} /></div>
    <span className="text-[10px] font-black uppercase tracking-widest text-center">{label}</span>
    <div className="flex items-center gap-2 px-3 py-1 bg-zinc-100 rounded-full">
      <Lock size={10} className="text-zinc-400" />
      <span className="text-[8px] font-black uppercase text-zinc-400">Locked</span>
    </div>
  </div>
);

const DocumentsView = ({ data, onUpload, uploading }) => (
  <div className="max-w-4xl space-y-8 animate-in fade-in duration-500 text-black">
    <div className="bg-white p-12 rounded-[3.5rem] border border-gray-100 shadow-sm">
      <h3 className="text-2xl font-black mb-8 italic underline decoration-orange-500">Required Documents</h3>
      <div className="space-y-6">
        {data?.documents ? Object.entries(data.documents).map(([key, docInfo]) => (
          <div key={key} className="flex justify-between items-center p-6 bg-gray-50 rounded-[2rem] border border-gray-100 group hover:border-orange-500 transition-all">
            <div className="flex items-center gap-6">
              <div className={`p-4 rounded-2xl ${docInfo.status === 'Done' ? 'bg-green-100 text-green-600' : 'bg-orange-100 text-orange-600'}`}>
                {docInfo.status === 'Done' ? <CheckCircle size={24}/> : <Clock size={24}/>}
              </div>
              <div>
                <p className="text-xs font-black uppercase tracking-wider">{key.replace(/([A-Z])/g, ' $1').trim()}</p>
                <p className={`text-[10px] font-bold uppercase ${docInfo.status === 'Done' ? 'text-green-500' : 'text-orange-500'}`}>{docInfo.status}</p>
              </div>
            </div>
            {docInfo.url ? (
              <a href={docInfo.url} target="_blank" rel="noreferrer" className="p-4 bg-white rounded-xl shadow-sm hover:text-orange-500"><ExternalLink size={20}/></a>
            ) : (
              <div className="relative">
                 <input type="file" disabled={uploading} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" onChange={(e) => onUpload(e.target.files[0], key)} />
                 <button className="p-4 bg-black text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-orange-500">{uploading ? '...' : <Upload size={18}/>}</button>
              </div>
            )}
          </div>
        )) : <p className="text-center text-gray-300 italic">No document slots assigned.</p>}
      </div>
    </div>
  </div>
);

const FinancialView = ({ data, onUpload, uploading }) => (
  <div className="max-w-4xl space-y-8 animate-in fade-in duration-500 text-black">
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="p-8 bg-black text-white rounded-[2.5rem] border-b-4 border-orange-500">
        <span className="text-[10px] font-black uppercase opacity-60">Aid Category</span>
        <p className="text-2xl font-black mt-1 italic">{data?.financialAid?.aidType || 'Not Specified'}</p>
      </div>
      <div className="p-8 bg-white border border-gray-100 rounded-[2.5rem]">
        <span className="text-[10px] font-black text-gray-400 uppercase">Awarded</span>
        <p className="text-2xl font-black text-orange-500">R{data?.financialAid?.awardedAmount || 0}</p>
      </div>
    </div>
    <div className="bg-white p-12 rounded-[3.5rem] border border-gray-100 shadow-sm">
      <h3 className="text-2xl font-black mb-6 italic underline decoration-orange-500">Financial Aid Application</h3>
      <UploadBox label="Upload Proof of Income / Bank Statements" category="financialProof" onUpload={onUpload} uploading={uploading} />
    </div>
  </div>
);

const SupportView = ({ data, userUid }) => {
  const [ticket, setTicket] = useState({ subject: '', message: '' });
  const [isSending, setIsSending] = useState(false);

  const handleSubmitTicket = async (e) => {
    e.preventDefault();
    setIsSending(true);
    try {
      await updateDoc(doc(db, "applicants", userUid), {
        supportTickets: arrayUnion({ ...ticket, status: "Open", createdAt: new Date().toISOString() })
      });
      alert("Ticket Sent!");
      setTicket({ subject: '', message: '' });
    } catch (err) { console.error(err); } finally { setIsSending(false); }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 animate-in fade-in duration-500 text-black">
      <div className="lg:col-span-2 bg-white p-12 rounded-[3.5rem] border border-gray-100 shadow-sm">
        <h3 className="text-2xl font-black mb-6 italic underline decoration-orange-500">Log Support Ticket</h3>
        <form onSubmit={handleSubmitTicket} className="space-y-6">
          <InputBlock label="Subject" value={ticket.subject} onChange={(e) => setTicket({...ticket, subject: e.target.value})} />
          <textarea className="w-full p-6 bg-gray-50 rounded-3xl text-xs font-bold min-h-[150px] outline-none focus:ring-2 ring-orange-500/20" value={ticket.message} onChange={(e) => setTicket({...ticket, message: e.target.value})} placeholder="Describe your technical or academic issue..." />
          <button type="submit" disabled={isSending} className="w-full p-6 bg-black text-white rounded-3xl font-black text-[10px] uppercase hover:bg-orange-500 transition-all flex items-center justify-center gap-3">
            <Send size={16} /> {isSending ? "Sending..." : "Submit Ticket"}
          </button>
        </form>
      </div>
      <div className="bg-white border border-gray-100 p-8 rounded-[3rem] shadow-sm">
        <h4 className="text-[10px] font-black uppercase tracking-widest text-orange-500 mb-6 flex items-center gap-2"><Clock size={14} /> Active Requests</h4>
        <div className="space-y-4 max-h-[400px] overflow-y-auto">
          {data?.supportTickets?.map((t, idx) => (
            <div key={idx} className="p-5 bg-gray-50 rounded-2xl border border-transparent">
              <span className="text-[8px] font-black uppercase px-2 py-1 bg-orange-100 text-orange-600 rounded-md mb-2 inline-block">{t.status}</span>
              <p className="text-[10px] font-black uppercase truncate">{t.subject}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

const ProfileView = ({ data, onUpload, uploading }) => (
  <div className="max-w-4xl bg-white p-12 rounded-[3.5rem] border border-gray-100 shadow-sm space-y-10 text-black">
    <div className="flex flex-col md:flex-row items-center gap-8 pb-8 border-b border-gray-50">
      <div className="relative">
        <div className="w-32 h-32 bg-black text-white text-5xl font-black rounded-[2.5rem] flex items-center justify-center border-4 border-orange-500 overflow-hidden shadow-xl">
          {data?.photoURL ? <img src={data.photoURL} alt="Profile" className="w-full h-full object-cover" /> : data?.fullName?.charAt(0)}
        </div>
        <label className="absolute bottom-0 right-0 p-2 bg-orange-500 rounded-xl text-black cursor-pointer shadow-lg"><Upload size={16} /><input type="file" className="hidden" onChange={(e) => onUpload(e.target.files[0], 'photoURL')} disabled={uploading} /></label>
      </div>
      <div className="text-center md:text-left">
        <h3 className="text-3xl font-black italic">{data?.fullName}</h3>
        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-orange-500">Student ID: {data?.studentId}</p>
      </div>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
      <InputBlock label="Full Name" value={data?.fullName} disabled />
      <InputBlock label="Email Address" value={data?.email} disabled />
      <InputBlock label="Faculty" value={data?.faculty} disabled />
      <InputBlock label="Registered Program" value={data?.programName} disabled />
    </div>
  </div>
);

const BlogView = () => (
  <div className="max-w-4xl space-y-12 animate-in fade-in duration-500 text-black">
    <div className="relative h-96 rounded-[4rem] overflow-hidden shadow-2xl group">
      <img src="https://www.dropbox.com/scl/fi/dwsj8twc944wvu3yrqnuy/1000013719.jpg?rlkey=6y72i93cz74e09g3fx8z7v3gb&st=p9yjbity&dl=1" alt="Article" className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105" />
      <div className="absolute inset-0 bg-gradient-to-t from-black via-black/40 to-transparent flex flex-col justify-end p-12">
        <span className="text-[10px] font-black text-orange-500 uppercase tracking-[0.4em] mb-4">Featured Article</span>
        <h2 className="text-3xl md:text-4xl font-black text-white italic leading-tight max-w-2xl">Shaping the Future of Learning in Africa.</h2>
      </div>
    </div>
    <article className="prose prose-slate max-w-none">
        <div className="p-10 bg-gray-50 rounded-[3rem] italic font-black text-lg text-black">
          "The future of African learning is dictated by the lived experience and aspirations of its young people."
        </div>
    </article>
  </div>
);

const AdminDashboard = () => {
  const [applicants, setApplicants] = useState([]);
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "applicants"), (snapshot) => {
      setApplicants(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    });
    return unsubscribe;
  }, []);
  const updateStatus = async (id, newStatus) => await updateDoc(doc(db, "applicants", id), { status: newStatus });

  return (
    <div className="space-y-8 animate-in fade-in duration-700 text-black bg-white rounded-[3.5rem] border border-gray-100 overflow-hidden">
      <div className="p-10 border-b border-gray-50 font-black italic text-2xl uppercase tracking-widest">Applicant Tracker</div>
      <table className="w-full text-left">
        <thead className="bg-gray-50 text-[10px] font-black uppercase tracking-widest text-gray-400 border-b">
          <tr><th className="p-8">Scholar</th><th className="p-8">Program</th><th className="p-8">Status</th></tr>
        </thead>
        <tbody className="divide-y">
          {applicants.map(app => (
            <tr key={app.id} className="hover:bg-gray-50 transition-colors">
              <td className="p-8"><p className="font-black">{app.fullName}</p><p className="text-[10px] text-gray-400">{app.email}</p></td>
              <td className="p-8 text-[10px] font-black uppercase">{app.programName}</td>
              <td className="p-8">
                <select value={app.status} onChange={(e) => updateStatus(app.id, e.target.value)} className="text-[10px] font-black uppercase bg-gray-100 p-3 rounded-xl border-none">
                  <option value="In Review">In Review</option>
                  <option value="Action Required">Action Required</option>
                  <option value="Approved">Approved</option>
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

// --- SHARED UI COMPONENTS ---
const SidebarItem = ({ icon: Icon, label, activeTab, setActiveTab }) => (
  <button onClick={() => setActiveTab(label)} className={`w-full flex items-center gap-4 px-10 py-5 transition-all relative group ${activeTab === label ? 'text-black' : 'text-gray-400 hover:text-black'}`}>
    {activeTab === label && <div className="absolute left-0 top-1/2 -translate-y-1/2 w-2 h-8 bg-orange-500 rounded-r-full"></div>}
    <Icon size={18} className={activeTab === label ? 'text-orange-500' : ''} />
    <span className="font-black text-[10px] uppercase tracking-[0.2em]">{label}</span>
  </button>
);

const UploadBox = ({ label, category, onUpload, uploading }) => (
  <div className="mt-8">
    <label className="block text-[10px] font-black uppercase text-gray-400 mb-4 tracking-widest">{label}</label>
    <div className="relative group">
      <input type="file" disabled={uploading} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" onChange={(e) => onUpload(e.target.files[0], category)} />
      <div className="w-full p-10 border-2 border-dashed border-gray-100 rounded-[3rem] flex flex-col items-center gap-3 transition-all bg-white group-hover:bg-orange-50/50 group-hover:border-orange-500">
        <Upload className={uploading ? "animate-bounce text-orange-500" : "text-gray-300 group-hover:text-orange-500"} size={40} />
        <span className="text-[10px] font-black uppercase tracking-widest text-gray-400">{uploading ? "Uploading..." : "Select File"}</span>
      </div>
    </div>
  </div>
);

const InputBlock = ({ label, value, onChange, disabled }) => (
  <div className="space-y-3">
    <label className="text-[10px] font-black uppercase text-gray-400 tracking-widest">{label}</label>
    <input disabled={disabled} value={value || ''} onChange={onChange} className={`w-full p-5 rounded-2xl text-xs font-bold border-2 border-transparent outline-none ${disabled ? 'bg-gray-100 text-gray-400' : 'bg-gray-50 focus:border-orange-500'}`} />
  </div>
);

const LoadingScreen = () => (
  <div className="h-screen flex items-center justify-center bg-[#FDFDFD]">
    <div className="flex flex-col items-center gap-6">
      <div className="w-16 h-16 border-4 border-t-orange-500 rounded-full animate-spin"></div>
      <span className="font-black text-[10px] uppercase tracking-[0.6em] text-gray-300">Syncing API Hub...</span>
    </div>
  </div>
);

export default App;