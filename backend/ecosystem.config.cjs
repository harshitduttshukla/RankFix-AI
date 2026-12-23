/**
 * PM2 processes for the RankFix backend. Run from backend/ after `npm run build`:
 *   pm2 start ecosystem.config.cjs && pm2 save
 * Both read settings from backend/.env (dotenv, relative to cwd).
 */
module.exports = {
  apps: [
    {
      name: 'rankfix-api',
      script: 'dist/server.js',
      cwd: __dirname,
      env: { NODE_ENV: 'production' },
      max_memory_restart: '1G',
      kill_timeout: 10000,
      time: true,
    },
    {
      // Crawls, audits, free SEO checks and AI jobs. Launches Chromium, so it gets more memory.
      name: 'rankfix-worker',
      script: 'dist/worker.js',
      cwd: __dirname,
      env: { NODE_ENV: 'production' },
      max_memory_restart: '2G',
      // Lets running jobs finish or hand back to the queue before PM2 kills the process.
      kill_timeout: 30000,
      time: true,
    },
  ],
};
