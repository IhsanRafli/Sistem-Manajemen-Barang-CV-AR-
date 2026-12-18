const { createAppServer } = require('../server');

const appServer = createAppServer();

module.exports = (req, res) => {
  appServer.emit('request', req, res);
};
