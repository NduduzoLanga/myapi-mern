require('dotenv').config({ path: './.env' });
const mongoose = require('mongoose');
const Applicant = require('./models/Applicant');

const sampleApplicant = {
  fullName: "John Doe",
  studentId: "A445871-003",
  email: "john.doe@example.com",
  application: {
    appId: "APP-2024-001",
    status: "In Review",
    faculty: "Short Term Specializations",
    program: "End User Compt. L1",
    submittedDate: new Date()
  },
  documents: {
    idCertificate: "Submitted",
    parentGuardianId: "Pending",
    otherDocs: []
  },
  financialAid: {
    requestedAmount: 5000,
    awardedAmount: 0,
    status: "Pending"
  }
};

async function addSampleData() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB');

    const existing = await Applicant.findOne({ studentId: "A445871-003" });
    if (existing) {
      console.log('Sample applicant already exists');
      return;
    }

    const applicant = new Applicant(sampleApplicant);
    await applicant.save();
    console.log('Sample applicant added successfully');
  } catch (error) {
    console.error('Error adding sample data:', error);
  } finally {
    mongoose.connection.close();
  }
}

addSampleData();