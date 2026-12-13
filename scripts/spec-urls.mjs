// The app-file JSON Schema (spec 2) at stable, versioned URLs (H061): /spec/v1.json (latest 1.x), /spec/v1.6.json (latest 1.6.x), /spec/v1.6.1.json (that release).
// Each copy's $id is its own URL when the site has a domain, so editors that follow $id find the same file.
export function specFiles(schemaText, version, site = "") {
  const [maj, min] = version.split(".");
  return [`v${maj}`, `v${maj}.${min}`, `v${version}`].map((name) => {
    const path = `spec/${name}.json`, schema = JSON.parse(schemaText);
    if (site) schema.$id = `${site}/${path}`;
    schema["x-version"] = version;
    return { path, text: JSON.stringify(schema, null, 2) + "\n" };
  });
}
