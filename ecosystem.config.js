/**
 * PM2 Ecosystem Configuration
 * 
 * This file configures PM2 to run the Polybot server continuously
 * 
 * Usage:
 *   pm2 start ecosystem.config.js        # Start the server
 *   pm2 stop polybot-server              # Stop the server
 *   pm2 restart polybot-server           # Restart the server
 *   pm2 logs polybot-server              # View logs
 *   pm2 status                           # Check status
 *   pm2 save                             # Save current process list
 *   pm2 startup                          # Setup PM2 to start on system boot
 */

module.exports = {
  apps: [{
    name: 'polybot-server',
    script: './server.js',
    instances: 1,
    exec_mode: 'fork',
    watch: false,
    max_memory_restart: '1G',
    env: {
      NODE_ENV: 'production',
      PORT: 3001
    },
    error_file: './logs/pm2-error.log',
    out_file: './logs/pm2-out.log',
    log_file: './logs/pm2-combined.log',
    time: true,
    merge_logs: true,
    autorestart: true,
    max_restarts: 10,
    min_uptime: '10s',
    restart_delay: 4000
  }]
};


