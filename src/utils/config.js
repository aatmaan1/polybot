/**
 * Global configuration loader
 * Loads from config/default.json and config/secrets.env
 */

const fs = require('fs');
const path = require('path');

// Load environment variables from multiple sources (priority: .env > secrets.env)
// .env file in root directory (user's private keys)
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
// Fallback to secrets.env if .env doesn't exist
require('dotenv').config({ path: path.join(__dirname, '../../config/secrets.env') });

let config = null;

function loadConfig() {
  if (config) return config;

  try {
    const configPath = path.join(__dirname, '../../config/default.json');
    const defaultConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    
    config = {
      ...defaultConfig,
      secrets: {
        privateKey: process.env.PRIVATE_KEY || '',
        polymarketApiKey: process.env.POLYMARKET_API_KEY || '',
        binanceApiKey: process.env.BINANCE_API_KEY || '',
        binanceSecretKey: process.env.BINANCE_SECRET_KEY || ''
      }
    };

    return config;
  } catch (error) {
    console.error('[Config] Error loading config:', error.message);
    throw error;
  }
}

function getConfig() {
  return loadConfig();
}

function getThreshold(key) {
  const cfg = loadConfig();
  return cfg.thresholds?.[key];
}

function getUrl(key) {
  const cfg = loadConfig();
  return cfg.urls?.[key];
}

function getInterval(key) {
  const cfg = loadConfig();
  return cfg.intervals?.[key];
}

function getSecret(key) {
  const cfg = loadConfig();
  return cfg.secrets?.[key];
}

module.exports = {
  getConfig,
  getThreshold,
  getUrl,
  getInterval,
  getSecret
};

