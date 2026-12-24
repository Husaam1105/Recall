// Applies the saved theme before the first paint.
try { const t = localStorage.getItem('recall-theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch {}
