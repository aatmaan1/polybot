/**
 * Time utility functions
 */

/**
 * Get current timestamp in milliseconds
 */
function now() {
  return Date.now();
}

/**
 * Get current timestamp in seconds
 */
function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

/**
 * Check if timestamp is within last N seconds
 */
function isWithinSeconds(timestamp, seconds) {
  return (Date.now() - timestamp) < (seconds * 1000);
}

/**
 * Get minutes since timestamp
 */
function minutesSince(timestamp) {
  return (Date.now() - timestamp) / (1000 * 60);
}

/**
 * Get seconds since timestamp
 */
function secondsSince(timestamp) {
  return (Date.now() - timestamp) / 1000;
}

/**
 * Format timestamp to readable string
 */
function formatTime(timestamp) {
  return new Date(timestamp).toISOString();
}

/**
 * Get 15-minute interval start time
 */
function get15mIntervalStart(timestamp = Date.now()) {
  const date = new Date(timestamp);
  const minutes = date.getMinutes();
  const roundedMinutes = Math.floor(minutes / 15) * 15;
  date.setMinutes(roundedMinutes, 0, 0);
  return date.getTime();
}

module.exports = {
  now,
  nowSeconds,
  isWithinSeconds,
  minutesSince,
  secondsSince,
  formatTime,
  get15mIntervalStart
};

