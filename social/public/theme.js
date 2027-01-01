// Runs before the first paint, so the page never flashes in the wrong theme.
(function(){var r=document.documentElement,m=localStorage.mode||'system';r.dataset.palette=localStorage.palette||'bordeaux';r.dataset.mode=m==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):m;})();
