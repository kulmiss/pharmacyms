// More background jobs, added by each module.
export function extraJobs(): { name: string; everyMin: number; run: () => Promise<unknown> }[] {
  const w = () => import("./watchdog/jobs");
  return [
    {
      name: "backup.report",
      everyMin: 10,
      run: async () => (await import("./outside-alerts/backup-report")).backupReport(),
    },
    { name: "watchdog.check", everyMin: 15, run: async () => (await w()).watchdogCheck() },
    { name: "health.check", everyMin: 5, run: async () => (await w()).healthCheck() },
    { name: "outside.alerts", everyMin: 2, run: async () => (await import("./outside-alerts/check")).outsideCheck() },
    { name: "email.send", everyMin: 1, run: async () => (await import("./email/queue")).sendDue() },
    { name: "email.reports", everyMin: 5, run: async () => (await import("./email/reports")).emailReports() },
    {
      name: "telegram.summary",
      everyMin: 5,
      run: async () => (await import("./outside-alerts/daily-summary")).dailySummary(),
    },
    { name: "stock.alerts", everyMin: 15, run: async () => (await import("./stock/new-alerts")).stockAlerts() },
    { name: "email.version", everyMin: 60, run: async () => (await import("./email/alerts")).emailNewVersion() },
    { name: "email.clean", everyMin: 24 * 60, run: async () => (await import("./email/queue")).cleanEmails() },
  ];
}
