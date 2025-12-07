import axios from 'axios';

// A small, opinionated wrapper around a sportsbook odds provider API (default: TheOddsAPI)
// This service is intentionally minimal and intended for demonstration:
// - It reads the API key and base URL from Vite envs
// - It attempts to map known POLY sports to TheOddsAPI sport keys
// - It searches events by matching team names parsed from the Polymarket `market` title
// - It returns an implied probability (0..1) for the first team in the market string

const DEFAULT_BASE = 'https://api.the-odds-api.com/v4';

// In-memory cache: { cacheKey: [events] }
const oddsCache = {};

const SPORTS_MAP = {
  NHL: 'icehockey_nhl',
  NBA: 'basketball_nba',
  NFL: 'americanfootball_nfl',
  MLB: 'baseball_mlb',
  SOCCER: 'soccer_epl', // best-effort: pick a general soccer key when unknown
  UFC: 'mma_mixed_martial_arts',
};

function normalizeTeamName(t) {
  return t ? t.replace(/[.]/g, '').trim().toLowerCase() : '';
}

function parseTeams(marketName) {
  if (!marketName) return [];
  // Splits: "TeamA vs. TeamB", "TeamA vs TeamB", "TeamA at TeamB", "TeamA @ TeamB"
  const parts = marketName.split(/\s+vs\.?\s+|\s+at\s+|\s+@\s+/i).map(p => p.trim()).filter(Boolean);
  return parts;
}

async function fetchOddsFromProvider(apiKey) {
  const cacheKey = 'nba_odds';
  
  // Check cache first
  if (oddsCache[cacheKey]) {
    console.debug(`Cache hit for ${cacheKey}`);
    return oddsCache[cacheKey];
  }
  
  try {
    // Call backend proxy at localhost:3001 (API key stays server-side)
    const res = await axios.get('https://flask-hello-world-nine-pi-50.vercel.app/api/odds/basketball_nba');
    // Store in cache
    oddsCache[cacheKey] = res.data;
    console.debug(`Cached odds for ${cacheKey}`);
    return res.data;
  } catch (err) {
    console.error(`Error fetching odds: ${err?.message || err}`);
    // Return mock data as fallback when API fails (e.g., rate limit hit)
    console.warn('Returning mock NBA odds data due to API error');
    return getMockNBAOdds();
  }
}

function getMockNBAOdds() {
  // Mock NBA odds data for fallback when API is unavailable
  return [
    {
      id: 'mock_1',
      home_team: 'Los Angeles Lakers',
      away_team: 'Boston Celtics',
      bookmakers: [
        {
          key: 'draftkings',
          markets: [
            {
              key: 'moneyline',
              outcomes: [
                { name: 'Los Angeles Lakers', price: 1.95 },
                { name: 'Boston Celtics', price: 1.90 }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'mock_2',
      home_team: 'Golden State Warriors',
      away_team: 'Denver Nuggets',
      bookmakers: [
        {
          key: 'draftkings',
          markets: [
            {
              key: 'moneyline',
              outcomes: [
                { name: 'Golden State Warriors', price: 2.10 },
                { name: 'Denver Nuggets', price: 1.75 }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'mock_3',
      home_team: 'Miami Heat',
      away_team: 'Milwaukee Bucks',
      bookmakers: [
        {
          key: 'draftkings',
          markets: [
            {
              key: 'moneyline',
              outcomes: [
                { name: 'Miami Heat', price: 2.05 },
                { name: 'Milwaukee Bucks', price: 1.80 }
              ]
            }
          ]
        }
      ]
    }
  ];
}

export async function getFairPriceForEvent(eventRow) {
  // eventRow: { key, id, market, slug, category, sub, polyPrice, liquidity }
  const apiKey = import.meta.env.VITE_ODDS_API_KEY;
  if (!apiKey) {
    console.warn('VITE_ODDS_API_KEY not set; skipping odds fetch');
    return null;
  }

  const teams = parseTeams(eventRow.market);
  // Only attempt fair price lookup for head-to-head markets that include two teams.
  // If a market isn't in the "Team A vs Team B" form (or `at`/`@`), skip it.
  if (!teams || teams.length < 2) {
    console.debug('Skipping non-H2H market:', eventRow.market);
    return null;
  }
  const [teamA, teamB] = teams;

  try {
    const allEvents = await fetchOddsFromProvider(apiKey);
    if (!Array.isArray(allEvents) || allEvents.length === 0) {
      return null;
    }

    const normA = normalizeTeamName(teamA);
    const normB = normalizeTeamName(teamB);

    // Find event where both teams are present
    const match = allEvents.find(ev => {
      const home_team = normalizeTeamName(ev.home_team);
      const away_team = normalizeTeamName(ev.away_team);
        console.log("Home Team:", home_team, "Away Team:", away_team);
      if (home_team.includes(normA) && away_team.includes(normB)) return true;
      else if (home_team.includes(normB) && away_team.includes(normA)) return true;
    });

    if (!match) {
      // fallback: find when either team appears (best-effort)
      const match2 = allEvents.find(ev => {
        const names = (ev.teams || []).map(normalizeTeamName);
        return names.includes(normA) || names.includes(normB);
      });
      if (!match2) return null;
      // use match2
      return _extractNoVigProbability(match2, teamA);
    }

    return _extractNoVigProbability(match, teamA);
  } catch (err) {
    console.error('Error in oddsService.getFairPriceForEvent', err?.message || err);
    return null;
  }
}

function _extractImpliedProbability(providerEvent, targetTeam) {
  // Provider event has `bookmakers[]`. Choose DraftKings if available, else first bookmaker.
  const bookmakers = providerEvent.bookmakers || [];
  if (bookmakers.length === 0) return null;
  const preferred = bookmakers.find(b => b.key && b.key.toLowerCase().includes('draftkings')) || bookmakers[0];
  const markets = preferred?.markets || [];
  if (markets.length === 0) return null;
  const moneyline = markets.find(m => m.key === 'moneyline' || m.market_key === 'moneyline') || markets[0];
  const outcomes = moneyline?.outcomes || [];
  if (outcomes.length === 0) return null;

  // Find the named team's price
  const normTarget = normalizeTeamName(targetTeam);
  const found = outcomes.find(o => normalizeTeamName(o.name).includes(normTarget)) || outcomes[0];
  const decimalOdds = Number(found.price);
  if (!decimalOdds || decimalOdds <= 0) return null;

  const impliedProb = 1 / decimalOdds;
  return impliedProb;
}

/**
 * Calculates the No-Vig Probability for a target team in a head-to-head market.
 * This removes the bookmaker's commission (vigorish) to find the true market probability.
 * * @param {Object} providerEvent - The event object from the sports odds API.
 * @param {string} targetTeam - The name of the team to find the probability for.
 * @returns {number|null} The No-Vig Probability (decimal, 0 to 1), or null on failure.
 */
function _extractNoVigProbability(providerEvent, targetTeam) {
    // 1. Find the Moneyline Market (DraftKings preferred)
    const bookmakers = providerEvent.bookmakers || [];
    if (bookmakers.length === 0) return null;
    
    // Prioritize DraftKings, otherwise use the first available bookmaker
    const preferred = bookmakers.find(b => b.key && b.key.toLowerCase().includes('draftkings')) || bookmakers[0];
    const markets = preferred?.markets || [];
    if (markets.length === 0) return null;

    // We MUST use the head-to-head (moneyline) market for normalization
    const moneyline = markets.find(m => m.key === 'h2h' || m.key === 'moneyline' || m.market_key === 'moneyline') || markets[0];
    const allOutcomes = moneyline?.outcomes || [];
    if (allOutcomes.length < 2) return null; // Need at least two outcomes to calculate vig

    // 2. Calculate Total Implied Probability (The Overround)
    const impliedProbabilities = [];
    let overroundSum = 0;
    
    // Iterate over ALL outcomes in the market
    for (const outcome of allOutcomes) {
        const decimalOdds = Number(outcome.price);
        if (!decimalOdds || decimalOdds <= 1) { // 1 is the theoretical max price for 100% chance
            // If any outcome has bad data, we cannot calculate the normalization
            return null;
        }

        const impliedProb = 1 / decimalOdds;
        
        // Store the probability AND add it to the sum
        impliedProbabilities.push({
            name: outcome.name,
            prob: impliedProb,
        });
        overroundSum += impliedProb;
    }
    
    // Check for bad sum (should be > 1.0 for a sportsbook)
    if (overroundSum <= 1.0 || overroundSum > 1.5) { 
        console.warn('Invalid Overround sum:', overroundSum);
        return null;
    }

    // 3. Find Target Team's No-Vig Probability
    const normTarget = normalizeTeamName(targetTeam);
    const foundTarget = impliedProbabilities.find(o => normalizeTeamName(o.name).includes(normTarget));
    
    if (!foundTarget) {
        // Fallback to the first outcome if team name matching fails (original logic)
        console.warn('Target team not found. Using first outcome for normalization.');
        const firstOutcome = impliedProbabilities[0];
        // Normalize the first outcome's implied probability
        return firstOutcome.prob / overroundSum;
    }

    // Normalize the target team's implied probability by dividing by the total sum
    const noVigProb = foundTarget.prob / overroundSum;
    
    return noVigProb;
}
export default { getFairPriceForEvent };
