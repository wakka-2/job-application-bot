module.exports = {
  apps: [
    {
      name: 'job-bot',
      script: './apps/bot/dist/index.js',
      interpreter: 'node',
      env_file: '.env',
      restart_delay: 5000,
      max_restarts: 10,
      watch: false,
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      error_file: './logs/bot-error.log',
      out_file: './logs/bot-out.log',
    },
    {
      name: 'job-dashboard',
      script: 'npx',
      args: 'serve -s apps/dashboard/dist -l 3000',
      watch: false,
      log_date_format: 'YYYY-MM-DD HH:mm:ss',
      error_file: './logs/dashboard-error.log',
      out_file: './logs/dashboard-out.log',
    },
    // local-agent runs on YOUR PC, not the VPS — start manually:
    // pnpm --filter @job-bot/local-agent start
  ],
};
