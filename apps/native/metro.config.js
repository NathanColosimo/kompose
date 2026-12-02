import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { getDefaultConfig } = require("expo/metro-config");
const { withUniwindConfig } = require("uniwind/metro");

const projectRoot = import.meta.dirname;
const config = getDefaultConfig(projectRoot);
// The task parser's weights (packages/task-parser/task-parser.bin).
config.resolver.assetExts.push("bin");

export default withUniwindConfig(config, {
  cssEntryFile: "./global.css",
});
