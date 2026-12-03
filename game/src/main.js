// Bootstrap for Neon Velocity. Creates the game on #game and exposes the
// debug handle window.__neonvelocity for headless tests.

import { createGame } from './game.js';

const canvas = document.getElementById('game');
const game = createGame(canvas);
window.__neonvelocity = game;
