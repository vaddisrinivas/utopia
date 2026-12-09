// Hermes can't compile ES2024 /v regexes (jsonpath-plus uses them): lower them to /u.
module.exports = (api) => {
  api.cache(true);
  return { presets: ["babel-preset-expo"], plugins: ["@babel/plugin-transform-unicode-sets-regex"] };
};
