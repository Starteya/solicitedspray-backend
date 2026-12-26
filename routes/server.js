// backend/routes/server.js
require('dotenv').config(); // Load environment variables

const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const morgan = require('morgan');
const app = express();

const allowedOrigins = process.env.NODE_ENV === 'production' ? [
  'https://solicitedspray.com',
  'https://www.solicitedspray.com',
  'https://solicitedspray.web.app',
  'https://solicitedspray.firebaseapp.com',
] : [

  'http://localhost:3000',
  'http://localhost:5000'
];


app.use(cors({

  origin: function (origin, callback) {
    if (!origin) return callback(null, true);

    if (allowedOrigins.indexOf(origin) === -1) {

      const msg = 'The CORS policy for this site does not allow access from the specified Origin.';

      return callback(new Error(msg), false);

    }

    return callback(null, true);

  },

  credentials: true,

}));

app.use(express.json({limit: '10kb'}));
app.use(morgan('combined'));

// Import routes
const routeRoutes = require('./routes');
const contactRoutes = require('./contact');
const authRoutes = require('./auth');
//const aggregateRoutes = require('./aggregate'); 
// Use routes
app.use('/api/routes', routeRoutes);
app.use('/api/contact', contactRoutes);
app.use('/api/auth', authRoutes);
//app.use('/api/aggregate', aggregateRoutes);

// Connect to MongoDB
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => {
    console.log('MongoDB connected');

    // Start server only after MongoDB is connected
    const PORT = process.env.PORT || 8080;
    app.listen(PORT, () => {
      console.log(`Server is running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('MongoDB connection error:', err);
    process.exit(1); // Exit on connection failure
  });
