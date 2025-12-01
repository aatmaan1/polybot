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

function getTrading(key) {
  const cfg = loadConfig();
  return cfg.trading?.[key];
}

function isTradingEnabled() {
  const cfg = loadConfig();
  return cfg.trading?.enabled === true;
}

function getSecret(key) {
  // First check environment variables (from .env or secrets.env)
  const envKey = key.toUpperCase();
  if (process.env[envKey]) {
    return process.env[envKey];
  }
  
  // Handle CLOB credentials with different naming conventions
  if (key.toLowerCase() === 'clob_api_key' || key.toLowerCase() === 'clobapikey') {
    return process.env.CLOB_API_KEY || null;
  }
  if (key.toLowerCase() === 'clob_secret' || key.toLowerCase() === 'clobsecret') {
    return process.env.CLOB_SECRET || null;
  }
  if (key.toLowerCase() === 'clob_pass_phrase' || key.toLowerCase() === 'clobpassphrase' || key.toLowerCase() === 'clob_passphrase') {
    return process.env.CLOB_PASS_PHRASE || process.env.CLOB_PASSPHRASE || null;
  }
  
  // Fallback to config secrets
  const cfg = loadConfig();
  return cfg.secrets?.[key];
}

// Allow runtime update of config (for test_run_bot.js)
// This updates the cached config object
function updateConfig(key, value) {
  const cfg = loadConfig(); // Get cached config
  const keys = key.split('.');
  let obj = cfg;
  for (let i = 0; i < keys.length - 1; i++) {
    if (!obj[keys[i]]) obj[keys[i]] = {};
    obj = obj[keys[i]];
  }
  obj[keys[keys.length - 1]] = value;
  // Config is cached, so updates persist
}

module.exports = {
  getConfig,
  getThreshold,
  getUrl,
  getInterval,
  getTrading,
  isTradingEnabled,
  getSecret,
  updateConfig
};

