# Private keys in text files, for scripts/scan-release.sh: prints "<file>: <sha256 of the key's base64>" for each key that is not in the allow list.
# A header with no key data after it (code that builds a PEM, a placeholder) is not a key. Usage: python3 -I pem-keys.py <allow-file> <file>...
import hashlib, re, sys
allow = {l.split()[0] for l in open(sys.argv[1]) if l.strip() and not l.startswith("#")}
pem = re.compile(r"-----BEGIN ((?:[A-Z0-9]+ )*)PRIVATE KEY-----(.*?)-----END \1PRIVATE KEY-----", re.S)
bad = 0
for f in sys.argv[2:]:
    s = open(f, encoding="utf-8", errors="ignore").read()
    heads = len(re.findall(r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----", s))
    found = 0
    for m in pem.finditer(s):
        body = re.sub(r"(\\r|\\n|\s)+", "\n", m.group(2))
        body = "".join(l for l in body.split("\n") if ":" not in l)  # Proc-Type/DEK-Info headers of an encrypted key
        if not re.fullmatch(r"[A-Za-z0-9+/=]{40,}", body): continue
        found += 1
        h = hashlib.sha256(body.encode()).hexdigest()
        if h not in allow: print(f"{f}: {h}"); bad = 1
    if heads > found and re.search(r"-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----\s*(\\r)?(\\n)?\s*[A-Za-z0-9+/]{40}", s) and not found:
        print(f"{f}: a key that could not be read"); bad = 1
sys.exit(bad)
