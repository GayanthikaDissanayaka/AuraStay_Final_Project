const express = require('express');
const router = express.Router();

// GET /api/orders
router.get('/', async (req, res) => {
  return res.status(200).json([
    {
      id: '1024',
      item: 'Seafood Kottu + Lime Juice',
      table: 'Table 5',
      roomNumber: '101',
      status: 'preparing',
      totalAmount: 2300,
      createdAt: new Date(),
    },
    {
      id: '1025',
      item: 'Dinner Buffet Set',
      table: 'Room 204',
      roomNumber: '204',
      status: 'ready',
      totalAmount: 3800,
      createdAt: new Date(),
    },
  ]);
});

// POST /api/orders
router.post('/', async (req, res) => {
  const newOrder = {
    id: Date.now().toString(),
    status: 'preparing',
    createdAt: new Date(),
    ...req.body,
  };
  return res.status(201).json({
    message: 'Order placed successfully',
    order: newOrder,
  });
});

// PATCH /api/orders/:id/status
router.patch('/:id/status', async (req, res) => {
  const { status } = req.body;
  return res.status(200).json({
    message: `Order #${req.params.id} updated to ${status}`,
    id: req.params.id,
    status,
  });
});

// DELETE /api/orders/:id
router.delete('/:id', async (req, res) => {
  return res.status(200).json({
    message: `Order #${req.params.id} cancelled successfully`,
  });
});

module.exports = router;
