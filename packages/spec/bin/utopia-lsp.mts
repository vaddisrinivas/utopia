#!/usr/bin/env -S npx tsx
// The app-file language server, over stdio: `utopia-lsp --stdio`. Point an editor at it for *.utopia.json and *.utopia.yaml (YAML and short form: ADR 0077)
// (VS Code: any generic LSP client extension with command "npx tsx packages/spec/bin/utopia-lsp.mts --stdio"). Logic: ../src/lsp.ts.
import { createConnection, ProposedFeatures, TextDocumentSyncKind, TextDocuments } from "vscode-languageserver/node";
import { TextDocument } from "vscode-languageserver-textdocument";
import { complete, definition, diagnostics, hover, open } from "../src/lsp";

const connection = createConnection(ProposedFeatures.all), docs = new TextDocuments(TextDocument);
connection.onInitialize(() => ({ capabilities: { textDocumentSync: TextDocumentSyncKind.Incremental, completionProvider: { triggerCharacters: ['"', ":"] }, hoverProvider: true, definitionProvider: true } }));
const as = (d: TextDocument) => open(d.getText(), d.uri);
const push = async (d: TextDocument) => connection.sendDiagnostics({ uri: d.uri, diagnostics: await diagnostics(as(d)) });
docs.onDidChangeContent((e) => void push(e.document));
docs.onDidClose((e) => void connection.sendDiagnostics({ uri: e.document.uri, diagnostics: [] }));
connection.onCompletion((p) => { const d = docs.get(p.textDocument.uri); return d ? complete(as(d), p.position) : null; });
connection.onHover((p) => { const d = docs.get(p.textDocument.uri); return d ? hover(as(d), p.position) : null; });
connection.onDefinition((p) => { const d = docs.get(p.textDocument.uri); return d ? definition(as(d), p.position) : null; });
docs.listen(connection);
connection.listen();
