const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);

config.server = config.server || {};
// Replit serves this app under /ga-mobile/. A standalone Android build must not
// use that prefix, or the packaged app looks for its code in the wrong place.
if (process.env.REPLIT_DEV_DOMAIN || process.env.REPLIT_EXPO_DEV_DOMAIN) {
  config.server.publicPath = "/ga-mobile/";
}

config.server.enhanceMiddleware = (middleware) => {
  return (req, res, next) => {
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    res.setHeader("Surrogate-Control", "no-store");
    return middleware(req, res, next);
  };
};

module.exports = config;
