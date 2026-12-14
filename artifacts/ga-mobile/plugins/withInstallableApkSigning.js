const { withAppBuildGradle, withGradleProperties } = require("expo/config-plugins");

/**
 * Phone install build:
 * - keep v1, v2, and v3 signatures so the package installer accepts the APK
 * - ship only ARM phone libraries, which drops the unused emulator copies
 */
function withInstallableApkSigning(config) {
  config = withGradleProperties(config, (mod) => {
    const next = mod.modResults.filter(
      (item) => !(item.type === "property" && item.key === "reactNativeArchitectures"),
    );
    next.push({
      type: "property",
      key: "reactNativeArchitectures",
      value: "armeabi-v7a,arm64-v8a",
    });
    mod.modResults = next;
    return mod;
  });

  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== "groovy") {
      return mod;
    }
    let contents = mod.modResults.contents;
    if (!contents.includes("enableV1Signing true")) {
      contents = contents.replace(
        /signingConfigs\s*\{\s*debug\s*\{/,
        `signingConfigs {
        debug {
            enableV1Signing true
            enableV2Signing true
            enableV3Signing true`,
      );
    }
    if (!contents.includes("abiFilters")) {
      contents = contents.replace(
        /defaultConfig\s*\{/,
        `defaultConfig {
        ndk {
            abiFilters "armeabi-v7a", "arm64-v8a"
        }`,
      );
    }
    mod.modResults.contents = contents;
    return mod;
  });
}

module.exports = withInstallableApkSigning;
