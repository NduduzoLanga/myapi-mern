require('dotenv').config({ path: './.env' });
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

const app = express();

// Middleware
app.use(cors());
app.use(express.json()); // Allows the server to handle JSON data

// MongoDB Connection
console.log("Checking Mongo URI:", process.env.MONGO_URI ? "Found it!" : "Still undefined");

const MONGO_URI = process.env.MONGO_URI;
const PORT = process.env.PORT || 5000;

if (!MONGO_URI) {
  console.error('Missing MONGO_URI in .env');
  process.exit(1);
}

// Import Routes
const applicantRoute = require('./routes/applicants');

// Use Routes
app.use('/api/applicants', applicantRoute);

// Base Route
app.get('/', (req, res) => {
  res.send('myAPI Server is running and connected to DB!');
});

const startServer = async () => {
  try {
    await mongoose.connect(MONGO_URI, {
      serverSelectionTimeoutMS: 5000,
    });
    console.log('Connected to Azania Paragon Database');

    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    });
  } catch (err) {
    console.error('Database connection error:', err);
    process.exit(1);
  }
};

startServer();