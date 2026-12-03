// Bootstrap for Neon Velocity — Ultimate Edition.
// Creates the game on #game and exposes the debug handle
// window.__neonvelocity for headless play-tests.

import { createGame } from './game.js';

const canvas = document.getElementById('game');
const game = createGame(canvas);
window.__neonvelocity = game;
