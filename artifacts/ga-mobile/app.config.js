const domain = process.env.EXPO_PUBLIC_DOMAIN || 'replit.com';
const port = process.env.PORT || '8082';
const origin = domain.includes('replit.dev')
  ? `https://${domain}:3003`
  : `https://${domain}`;

module.exports = {
  expo: {
    name: "GA Scratch Counter",
    slug: "ga-mobile",
    owner: "rash54",
    version: "1.0.0",
    orientation: "portrait",
    icon: "./assets/images/icon.png",
    scheme: "ga-mobile",
    userInterfaceStyle: "light",
    newArchEnabled: true,
    splash: {
      image: "./assets/images/icon.png",
      resizeMode: "contain",
      backgroundColor: "#ffffff"
    },
    updates: {
      url: "https://u.expo.dev/122d5878-b06d-4d83-ab3f-85c97668044f",
      enabled: true,
      checkAutomatically: "NEVER",
      fallbackToCacheTimeout: 0
    },
    runtimeVersion: {
      policy: "appVersion"
    },
    ios: {
      supportsTablet: true
    },
    android: {
      package: "com.gascratch.counter",
      permissions: [
        "android.permission.CAMERA",
        "android.permission.RECORD_AUDIO"
      ]
    },
    web: {
      favicon: "./assets/images/icon.png"
    },
    plugins: [
      [
        "expo-router",
        {
          origin
        }
      ],
      [
        "expo-camera",
        {
          cameraPermission: "Allow GA Scratch Counter to scan scratch ticket barcodes with your camera."
        }
      ],
      "expo-font",
      "expo-web-browser",
      "expo-updates"
    ],
    experiments: {
      typedRoutes: true,
      reactCompiler: false
    },
    extra: {
      eas: {
        projectId: "122d5878-b06d-4d83-ab3f-85c97668044f"
      }
    }
  }
};
