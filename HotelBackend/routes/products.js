const express = require('express');
const router = express.Router();

// GET /api/products
router.get('/', async (req, res) => {
  return res.status(200).json({
    products: [
      { id: 'p1', name: 'Sri Lankan Rice & Curry', price: 1600, category: 'Food' },
      { id: 'p2', name: 'Spa Full Body Massage', price: 6500, category: 'Service' },
    ],
  });
});

// POST /api/products
router.post('/', async (req, res) => {
  return res.status(201).json({
    message: 'Product created successfully',
    product: { id: Date.now().toString(), ...req.body },
  });
});

// GET /api/products/:id
router.get('/:id', async (req, res) => {
  return res.status(200).json({
    id: req.params.id,
    name: 'Sample Product',
    price: 1500,
  });
});

module.exports = router;
