// Loaded before the server starts (NODE_OPTIONS=--require …, see docker-entrypoint.sh).
//
// Node gives every HTTP request five minutes to arrive in full. A 400 MB lecture file on a slow
// connection needs longer, so that limit is removed. The separate limit on receiving the request
// headers stays, which is what protects against connections that send nothing.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- preload scripts must be CommonJS
const http = require("node:http");

const createServer = http.createServer;
http.createServer = function (...args) {
  const server = createServer.apply(this, args);
  server.requestTimeout = 0;
  return server;
};
