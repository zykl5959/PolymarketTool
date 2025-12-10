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
        // Now returns an empty array on failure instead of null
        return []; 
    }

    const teams = parseTeams(eventRow.market);
    if (!teams || teams.length < 2) {
        console.debug('Skipping non-H2H market:', eventRow.market);
        return [];
    }
    const [teamA, teamB] = teams;

    try {
        const allEvents = await fetchOddsFromProvider(apiKey);
        if (!Array.isArray(allEvents) || allEvents.length === 0) {
            return [];
        }

        const normA = normalizeTeamName(teamA);
        const normB = normalizeTeamName(teamB);

        const match = allEvents.find(ev => {
            const home_team = normalizeTeamName(ev.home_team);
            const away_team = normalizeTeamName(ev.away_team);
            if (home_team.includes(normA) && away_team.includes(normB)) return true;
            else if (home_team.includes(normB) && away_team.includes(normA)) return true;
        });

        const bookmakers = match?.bookmakers || [];
        
        // If no direct match, try the fallback match and get its bookmakers
        if (!match) {
            const match2 = allEvents.find(ev => {
                const names = (ev.teams || []).map(normalizeTeamName);
                return names.includes(normA) || names.includes(normB);
            });
            if (match2) {
                bookmakers.push(...match2.bookmakers || []);
            }
        }
        
        // We now return the array of individual bookmaker probabilities
        return _getAllNoVigProbabilities(bookmakers, teamA);

    } catch (err) {
        console.error('Error in oddsService.getFairPriceForEvent', err?.message || err);
        return [];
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
 * Finds the no-vig probability for a target team from a single set of markets (i.e., one bookmaker).
 * @param {Array} bookmakerMarkets - The markets array from a single bookmaker.
 * @param {string} targetTeam - The name of the team to find the probability for.
 * @returns {number|null} The No-Vig Probability (decimal, 0 to 1), or null on failure.
 */
function _extractNoVigProbability(bookmakerMarkets, targetTeam) {
    // 1. Find the Moneyline Market
    if (!Array.isArray(bookmakerMarkets) || bookmakerMarkets.length === 0) return null;

    // We MUST use the head-to-head (moneyline) market for normalization
    const moneyline = bookmakerMarkets.find(m => m.key === 'h2h' || m.key === 'moneyline' || m.market_key === 'moneyline') || bookmakerMarkets[0];
    const allOutcomes = moneyline?.outcomes || [];
    if (allOutcomes.length < 2) return null; // Need at least two outcomes to calculate vig

    // 2. Calculate Total Implied Probability (The Overround)
    const impliedProbabilities = [];
    let overroundSum = 0;

    // Iterate over ALL outcomes in the market
    for (const outcome of allOutcomes) {
        const decimalOdds = Number(outcome.price);
        // We use a small tolerance above 1.0 (e.g., 1.01) as a sanity check for a valid price
        if (!decimalOdds || decimalOdds < 1.01) {
            // If any outcome has bad data, we cannot calculate the normalization for THIS bookmaker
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

    // Check for bad sum (should be > 1.0 for a sportsbook, but not excessively high)
    if (overroundSum <= 1.0 || overroundSum > 1.5) {
        // console.warn('Invalid Overround sum for a bookmaker:', overroundSum); // Removed for production code
        return null;
    }

    // 3. Find Target Team's No-Vig Probability
    const normTarget = normalizeTeamName(targetTeam);
    const foundTarget = impliedProbabilities.find(o => normalizeTeamName(o.name).includes(normTarget));

    if (!foundTarget) {
        // If team name matching fails, this bookmaker's data is not useful for this target team
        return null;
    }

    // Normalize the target team's implied probability by dividing by the total sum
    const noVigProb = foundTarget.prob / overroundSum;

    return noVigProb;
}



function _calculateAverageNoVigProbability(bookmakers, targetTeam) {
    if (!Array.isArray(bookmakers) || bookmakers.length === 0) return null;

    let totalNoVigProb = 0;
    let validCount = 0;

    for (const bookmaker of bookmakers) {
        const markets = bookmaker.markets || [];
        const noVigProb = _extractNoVigProbability(markets, targetTeam);

        if (noVigProb !== null) {
            totalNoVigProb += noVigProb;
            validCount++;
        } else {
             // console.debug(`Skipping bookmaker ${bookmaker.key || 'unknown'} due to bad data or no match.`);
        }
    }

    if (validCount === 0) {
        console.warn('Could not find valid No-Vig Probability from any bookmaker.');
        return null;
    }

    // The average fair price
    return totalNoVigProb / validCount;
}

/**
 * Calculates the No-Vig Probability for a target team for every available bookmaker.
 * This function replaces _calculateAverageNoVigProbability.
 * * @param {Array} bookmakers - The bookmakers array from the event object.
 * @param {string} targetTeam - The name of the team to find the probability for.
 * @returns {Array<Object>} An array of objects: [{ key: 'bookmaker_key', title: 'Bookmaker Title', fairPrice: 0.52 }, ...].
 */
function _getAllNoVigProbabilities(bookmakers, targetTeam) {
    if (!Array.isArray(bookmakers) || bookmakers.length === 0) return [];

    const results = [];

    for (const bookmaker of bookmakers) {
        const markets = bookmaker.markets || [];
        const noVigProb = _extractNoVigProbability(markets, targetTeam);
        
        if (noVigProb !== null) {
            results.push({
                key: bookmaker.key,
                // Use title if available, otherwise fall back to key
                title: bookmaker.title || bookmaker.key, 
                fairPrice: noVigProb,
            });
        }
    }

    return results;
}

export default { getFairPriceForEvent };

