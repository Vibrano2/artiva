/**
 * cPanel Application Entry Point (Phusion Passenger / Node.js App Manager)
 */
const app = require('./server');
const { Logger } = require('./src/utils/logger');

const port = process.env.PORT || 3000;

app.listen(port, '0.0.0.0', () => {
  Logger.info(`Artiva API listening on port ${port} via cPanel Passenger`);
});
