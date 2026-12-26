const express = require('express');
const requireAuth = require('../middleware/requireAuth');

const router = express.Router();

router.get('/me', requireAuth, (req, res) => {
  res.json({
    uid: req.user.uid,
    email: req.user.email || null,
    emailVerified: req.user.email_verified === true,
  });
});

module.exports = router;
