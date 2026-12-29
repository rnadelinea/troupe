// Runs before the first paint, so a dark screen never flashes white
if (matchMedia("(prefers-color-scheme: dark)").matches) document.documentElement.classList.add("dark");
