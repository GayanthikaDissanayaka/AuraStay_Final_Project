const express = require('express');
const router = express.Router();

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }
    // Auth logic / response
    return res.status(200).json({
      message: 'Login successful',
      user: { email, role: 'admin' },
      token: 'mock-jwt-token',
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { email, name, password, role } = req.body;
    return res.status(201).json({
      message: 'User registered successfully',
      user: { email, name, role: role || 'guest' },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/auth/me
router.get('/me', async (req, res) => {
  return res.status(200).json({
    user: { name: 'AuraStay Admin', email: 'admin@aurastay.com', role: 'admin' },
  });
});

module.exports = router;
