module.exports = ({ config }) => {
  const domain = process.env.EXPO_PUBLIC_DOMAIN;
  const origin = !domain
    ? undefined
    : domain.includes("replit.dev")
      ? `https://${domain}:3003`
      : `https://${domain}`;

  const plugins = (config.plugins || []).map((plugin) => {
    if (plugin === "expo-router" && origin) {
      return ["expo-router", { origin }];
    }
    return plugin;
  });

  return {
    ...config,
    plugins,
  };
};
