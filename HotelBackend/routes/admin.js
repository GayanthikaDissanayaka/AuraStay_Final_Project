const express = require('express');
const router = express.Router();

// GET /api/admin/stats
router.get('/stats', async (req, res) => {
  return res.status(200).json({
    totalHotels: 12,
    activeBookings: 34,
    revenueToday: 128500,
    occupancyRate: 82.5,
    pendingServices: 4,
  });
});

// GET /api/admin/reports
router.get('/reports', async (req, res) => {
  return res.status(200).json({
    monthlyRevenue: [
      { month: 'Jan', revenue: 450000 },
      { month: 'Feb', revenue: 520000 },
      { month: 'Mar', revenue: 610000 },
      { month: 'Apr', revenue: 580000 },
    ],
  });
});

module.exports = router;
