// Smoke build only: the web's sample account instead of a real one.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");
const config = getDefaultConfig(__dirname);
const web = path.resolve(__dirname, "../web");
const stub = (name) => ({ type: "sourceFile", filePath: path.join(__dirname, "smoke", name) });
config.watchFolders = [path.join(web, "src")];
config.resolver.nodeModulesPaths = [path.join(__dirname, "node_modules")];
config.resolver.resolveRequest = (context, name, platform) => {
  if (name === "web-mock") return context.resolveRequest(context, path.join(web, "src/data/mock.ts"), platform);
  if (context.originModulePath.startsWith(path.join(__dirname, "src"))) {
    if (name === "@/data/auth" || name === "./auth") return stub("auth.js");
    if (name === "@/data/api" || name === "./api") return stub("api.js");
  }
  if (context.originModulePath.startsWith(web)) {
    if (name === "@lexiro/contract") return context.resolveRequest(context, path.join(__dirname, "src/core/contract/index.ts"), platform);
    if (name.startsWith("@/")) return context.resolveRequest(context, path.join(web, "src", name.slice(2)), platform);
  }
  return context.resolveRequest(context, name, platform);
};
module.exports = config;
