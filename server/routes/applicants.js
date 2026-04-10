const express = require('express');
const router = express.Router();
const Applicant = require('../models/Applicant');

// GET a specific applicant by Student ID
router.get('/:id', async (req, res) => {
  try {
    const applicant = await Applicant.findOne({ studentId: req.params.id });
    if (!applicant) return res.status(404).json({ message: "Applicant not found" });
    res.json(applicant);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST create a new applicant
router.post('/', async (req, res) => {
  const applicant = new Applicant({
    fullName: req.body.fullName,
    studentId: req.body.studentId,
    email: req.body.email,
    application: {
      program: req.body.program,
      faculty: req.body.faculty
    }
  });

  try {
    const newApplicant = await applicant.save();
    res.status(201).json(newApplicant);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;