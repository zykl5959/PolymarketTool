// server.js
import express from 'express';
import axios from 'axios';
import https from 'https';
import cors from 'cors';
import dotenv from 'dotenv';

dotenv.config({ path: '../.env.local' });

// Debug: Log environment variables
console.log('Environment variables loaded:');
console.log('ODDS_API_KEY:', process.env.ODDS_API_KEY ? '✅ Set' : '❌ Not set');
console.log('VITE_ODDS_API_KEY:', process.env.VITE_ODDS_API_KEY ? '✅ Set' : '❌ Not set');
console.log('All env keys:', Object.keys(process.env).filter(k => k.includes('ODDS')));
console.log('All env keys:', Object.keys(process.env));

const app = express();

// Enable CORS for frontend (port 5173)
app.use(cors({
  origin: 'http://localhost:5173',
  credentials: true
}));

// In-memory cache: { sport: { data, timestamp } }
const oddsCache = {};
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

app.get('/api/odds/:sport', async (req, res) => {
  const { sport } = req.params;
  const apiKey = process.env.VITE_ODDS_API_KEY;

  if (!apiKey) {
    return res.status(400).json({ error: 'VITE_ODDS_API_KEY not set in environment' });
  }

  // Check cache
  if (oddsCache[sport] && Date.now() - oddsCache[sport].timestamp < CACHE_TTL) {
    console.log(`Cache hit for ${sport}`);
    return res.json(oddsCache[sport].data);
  }

  try {
    const response = await axios.get(
      `https://api.the-odds-api.com/v4/sports/${sport}/odds`,
      { params: { apiKey, regions: 'us', markets: 'h2h', oddsFormat: 'decimal' } }
    );
    
    // Cache the response
    oddsCache[sport] = {
      data: response.data,
      timestamp: Date.now()
    };
    console.log(`Fetched and cached odds for ${sport}`);
    
    res.json(response.data);
  } catch (err) {
    console.error(`Error fetching ${sport}:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

// Proxy Polymarket events to avoid CORS and keep any future logic server-side

app.listen(3002, () => console.log('Proxy server running on http://localhost:3002'));