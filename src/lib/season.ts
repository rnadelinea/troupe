/** Runs in the page's head, so the startup screen has its season before the first paint. December starts winter */
export const SEASON_SCRIPT = `document.documentElement.dataset.season=["winter","spring","summer","autumn"][Math.floor((new Date().getMonth()+1)%12/3)]`;
