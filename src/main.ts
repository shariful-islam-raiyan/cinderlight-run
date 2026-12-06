import { Game } from './game/game';

const game = new Game();
// Debug hook (god mode, mission advance, test driving) is only exposed with ?debug=1
if (new URLSearchParams(location.search).has('debug')) (window as any).__game = game;

game.init((p, t) => game.ui.setLoading(p, t)).then(() => {
  game.ui.hideLoading();
  game.setState('menu');
  game.ui.showMainMenu();
}).catch((err) => {
  console.error(err);
  game.ui.setLoading(1, 'Failed to start: ' + (err && err.message ? err.message : err));
});
