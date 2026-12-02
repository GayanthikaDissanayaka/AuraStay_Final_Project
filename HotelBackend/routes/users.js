const express = require('express');
const router = express.Router();

// GET /api/users
router.get('/', async (req, res) => {
  return res.status(200).json({
    users: [
      { id: '1', name: 'John Doe', email: 'john@example.com', role: 'guest' },
      { id: '2', name: 'Admin Manager', email: 'admin@aurastay.com', role: 'admin' },
    ],
  });
});

// GET /api/users/:id
router.get('/:id', async (req, res) => {
  return res.status(200).json({
    id: req.params.id,
    name: 'Sample User',
    email: 'user@example.com',
    role: 'guest',
  });
});

// PUT /api/users/:id
router.put('/:id', async (req, res) => {
  return res.status(200).json({
    message: 'User updated successfully',
    id: req.params.id,
    ...req.body,
  });
});

module.exports = router;
