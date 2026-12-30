// Runs before the first paint, so a saved dark theme does not flash white.
try {
  if (localStorage.getItem('theme') === 'dark') document.documentElement.dataset.theme = 'dark'
} catch { /* storage is blocked: the light theme stays */ }
