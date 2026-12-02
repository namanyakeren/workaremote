import { dashboard } from './server.mjs';

const { WORKA_RELAY_URL, WORKA_PANEL_KEY, DASHBOARD_USER, DASHBOARD_PASSWORD, PORT = '3000', HOST = '0.0.0.0' } = process.env;
dashboard({ relay: WORKA_RELAY_URL, panelKey: WORKA_PANEL_KEY, username: DASHBOARD_USER, password: DASHBOARD_PASSWORD })
  .listen(Number(PORT), HOST, () => console.log(`Dashboard mendengarkan di ${HOST}:${PORT}`));
