const mongoose = require('mongoose');

const ApplicantSchema = new mongoose.Schema({
  // Basic Info
  fullName: { type: String, required: true },
  studentId: { type: String, required: true, unique: true },
  email: { type: String, required: true },

  // Application Details
  application: {
    appId: String,
    status: { type: String, default: "In Review" },
    faculty: { type: String, default: "Short Term Specializations" },
    program: { type: String, default: "End User Copmt. L1" },
    submittedDate: { type: Date, default: Date.now }
  },

  // Documentation Status
  documents: {
    idCertificate: { type: String, default: "Pending" },
    parentGuardianId: { type: String, default: "Pending" },
    otherDocs: [String]
  },

  // Financial Aid Section
  financialAid: {
    requestedAmount: { type: Number, default: 0 },
    awardedAmount: { type: Number, default: 0 },
    status: { type: String, default: "Pending" }
  }
});

module.exports = mongoose.model('Applicant', ApplicantSchema);