#!/usr/bin/env python3
"""
Flask server proxy for Polymarket and odds API calls.
Replaces Node.js server.js with Python equivalent.
"""

import os
import sys
import json
import logging
import time
from urllib.parse import urlencode
from datetime import datetime, timedelta

import requests
from flask import Flask, request, jsonify
from flask_cors import CORS
from dotenv import load_dotenv

# Load environment from .env.local
load_dotenv('.env.local')

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

app = Flask(__name__)

# Enable CORS for frontend (port 5173)
CORS(app, origins=['http://localhost:5173','https://polymarket-tool.vercel.app'], supports_credentials=True)

# Environment variables
ODDS_API_KEY = os.getenv('VITE_ODDS_API_KEY')
logger.info('Environment variables loaded:')
logger.info(f"ODDS_API_KEY: {'✅ Set' if ODDS_API_KEY else '❌ Not set'}")
logger.info(f"VITE_ODDS_API_KEY: {'✅ Set' if os.getenv('VITE_ODDS_API_KEY') else '❌ Not set'}")

# In-memory cache: { sport: { data: {...}, timestamp: <float> } }
odds_cache = {}
CACHE_TTL = 5 * 60  # 5 minutes in seconds

# Session for connection pooling and retry logic
session = requests.Session()


@app.get('/api/odds/<sport>')
def get_odds(sport):
    """Proxy odds API request and cache the response."""
    
    if not ODDS_API_KEY:
        return jsonify({'error': 'VITE_ODDS_API_KEY not set in environment'}), 400

    # Check cache
    if sport in odds_cache:
        cache_entry = odds_cache[sport]
        age = time.time() - cache_entry['timestamp']
        if age < CACHE_TTL:
            logger.info(f"Cache hit for {sport}")
            return jsonify(cache_entry['data'])

    try:
        url = f'https://api.the-odds-api.com/v4/sports/{sport}/odds'
        logger.info(f"Fetching odds for {sport} from {url}")

        # Make request with retries and custom agent
        response = session.get(
            url,
            params={
                'apiKey': ODDS_API_KEY,
                'regions': 'us',
                'markets': 'h2h',
                'oddsFormat': 'decimal'
            },
            timeout=10,
            headers={
                'User-Agent': 'Mozilla/5.0 (compatible; Polymarket-Proxy/1.0)',
                'Accept': 'application/json'
            }
        )
        response.raise_for_status()

        data = response.json()
        
        # Cache the response
        odds_cache[sport] = {
            'data': data,
            'timestamp': time.time()
        }
        logger.info(f"Fetched and cached odds for {sport}")

        return jsonify(data)

    except requests.exceptions.RequestException as err:
        logger.error(f"Error fetching {sport}: {err}")
        return jsonify({'error': str(err)}), 500
    except Exception as err:
        logger.error(f"Unexpected error fetching {sport}: {err}")
        return jsonify({'error': 'Failed to fetch odds'}), 500


@app.get('/api/polymarket/events')
def get_polymarket_events():
    """Proxy Polymarket events API to avoid CORS issues."""
    
    try:
        # Collect query params
        params = request.args.to_dict()
        url = 'https://gamma-api.polymarket.com/events'

        logger.info(f"Proxying Polymarket request to {url} with params: {params}")

        # Build full URL for logging
        query_string = urlencode(params) if params else ''
        full_url = f"{url}?{query_string}" if query_string else url
        logger.info(f"Full proxied URL: {full_url}")

        # First attempt with standard agent
        try:
            response = session.get(
                url,
                params=params,
                timeout=10,
                headers={
                    'User-Agent': 'Mozilla/5.0 (compatible; Polymarket-Proxy/1.0)',
                    'Connection': 'close',
                    'Accept': 'application/json'
                }
            )
            response.raise_for_status()

            logger.info(f"Polymarket proxy response status: {response.status_code}")
            return jsonify(response.json())

        except requests.exceptions.ConnectionError as first_err:
            logger.error(f"First attempt error when proxying Polymarket: {first_err}")

            # Retry with relaxed SSL verification for diagnosis
            logger.warning("Connection error detected — retrying once with relaxed TLS (for diagnosis)")
            try:
                retry_response = session.get(
                    url,
                    params=params,
                    timeout=15,
                    verify=False,  # Relaxed TLS for diagnosis only
                    headers={
                        'User-Agent': 'Mozilla/5.0 (compatible; Polymarket-Proxy/1.0)',
                        'Connection': 'close',
                        'Accept': 'application/json'
                    }
                )
                retry_response.raise_for_status()
                logger.info(f"Retry response status: {retry_response.status_code}")
                return jsonify(retry_response.json())

            except requests.exceptions.RequestException as retry_err:
                logger.error(f"Retry attempt failed: {retry_err}")
                if hasattr(retry_err, 'response') and retry_err.response is not None:
                    logger.error(f"Upstream status on retry: {retry_err.response.status_code}")
                raise

        except requests.exceptions.RequestException as err:
            logger.error(f"Error proxying Polymarket events: {err}")
            if hasattr(err, 'response') and err.response is not None:
                logger.error(f"Upstream response status: {err.response.status_code}")
                try:
                    logger.error(f"Upstream response data: {json.dumps(err.response.json())[:1000]}")
                except Exception:
                    logger.error("Could not parse upstream response data")
            raise

    except Exception as err:
        logger.error(f"Unexpected error in Polymarket proxy: {err}", exc_info=True)
        return jsonify({'error': str(err) or 'Failed to fetch Polymarket events'}), 500


@app.get('/health')
def health():
    """Health check endpoint."""
    return jsonify({'status': 'ok'})


if __name__ == '__main__':
    logger.info('Starting proxy server on http://localhost:3001')
    app.run(host='localhost', port=3001, debug=False)
