const express = require('express');
const { db } = require('../config/firebase');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// GET /api/dashboard - aggregate stats, computed live from real data.
router.get('/', async (req, res, next) => {
  try {
    const userId = req.userId;

    const [websitesSnap, formsSnap, submissionsSnap] = await Promise.all([
      db.ref('websites').orderByChild('userId').equalTo(userId).get(),
      db.ref('forms').orderByChild('userId').equalTo(userId).get(),
      db.ref('submissions').orderByChild('userId').equalTo(userId).get()
    ]);

    const websiteIds = new Set();
    websitesSnap.forEach((child) => { if (child && child.key) websiteIds.add(String(child.key)); });
    const rawWebsites = websitesSnap.val();
    if (rawWebsites && typeof rawWebsites === 'object' && !Array.isArray(rawWebsites)) {
      Object.keys(rawWebsites).forEach((k) => { if (rawWebsites[k] != null) websiteIds.add(k); });
    }
    const totalWebsites = websiteIds.size;

    const formIds = new Set();
    formsSnap.forEach((child) => { if (child && child.key) formIds.add(String(child.key)); });
    const rawForms = formsSnap.val();
    if (rawForms && typeof rawForms === 'object' && !Array.isArray(rawForms)) {
      Object.keys(rawForms).forEach((k) => { if (rawForms[k] != null) formIds.add(k); });
    }
    const totalForms = formIds.size;

    const submissions = [];
    submissionsSnap.forEach((child) => submissions.push({ id: child.key, ...child.val() }));

    const totalSubmissions = submissions.length;
    const unreadSubmissions = submissions.filter((s) => !s.read).length;

    submissions.sort((a, b) => b.createdAt - a.createdAt);
    const recentSubmissions = submissions.slice(0, 8);

    res.json({
      stats: {
        totalWebsites,
        totalForms,
        totalSubmissions,
        unreadSubmissions
      },
      recentSubmissions
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
