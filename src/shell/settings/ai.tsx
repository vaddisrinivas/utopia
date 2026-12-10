import { useEffect, useState } from "react";
import { Btn, Field, Muted, Row, Section } from "../../renderer/ui";
import { DEVICE, ask, client, defaultModel, onDevice } from "../../utopia/ai";
import { library } from "../../utopia/device";
import { t } from "../strings";
import { More } from "./more";

/** Your own AI: a key, a server address (OpenRouter, LiteLLM, Ollama…), or the browser's built-in model. Tested on save. */
export function Ai() {
  const [key, setKey] = useState(library.key());
  const [url, setUrl] = useState(library.aiUrl());
  const [model, setModel] = useState(library.model());
  const [state, setState] = useState("");
  const [builtIn, setBuiltIn] = useState("");
  useEffect(() => void onDevice().then(setBuiltIn), []);
  const save = async (u = url) => {
    library.setKey(key);
    library.setAiUrl(u);
    library.setModel(model);
    setUrl(u);
    const ai = client(key.trim(), model.trim(), u.trim());
    if (!ai) return setState("AI is off");
    setState(u === DEVICE && builtIn !== "available" ? "Downloading the browser's model…" : "Testing…");
    try {
      setState(`✓ ${ai.name} · replied “${(await ask(ai, "Reply with just: OK")).trim().slice(0, 40)}”`);
    } catch (e) {
      setState(`✗ ${(e as Error).message.split("\n")[0]}`);
    }
  };
  const on = library.ai();
  return (
    <Section title={t("ai.title")}>
      <Muted>An API key picks its provider: Claude, Gemini, OpenRouter or OpenAI.</Muted>
      {url === DEVICE ? null : (
        <>
          <Field value={key} onChangeText={setKey} secureTextEntry autoCapitalize="none" placeholder="API key" accessibilityLabel="API key" />
          {/* any OpenAI-style server, and a model other than the provider's default: rare, so under More */}
          <More open={!!(url || model)}>
            <Field value={url} onChangeText={setUrl} autoCapitalize="none" placeholder="Server (optional), e.g. http://localhost:11434/v1" accessibilityLabel="AI server" />
            <Field value={model} onChangeText={setModel} autoCapitalize="none" placeholder={defaultModel(key, url) ? `Model (default ${defaultModel(key, url)})` : "Model"} accessibilityLabel="Model" />
          </More>
        </>
      )}
      <Row>
        {url === DEVICE ? <Btn label="Use a key or server" onPress={() => void save("")} /> : <Btn label="Save & test" kind="primary" onPress={() => void save()} />}
        {builtIn && url !== DEVICE ? <Btn label="Use this browser's AI" kind="ghost" onPress={() => void save(DEVICE)} /> : null}
      </Row>
      <Muted>{state || on?.name || "No AI yet: AI features are off"}</Muted>
      {url === DEVICE ? <Muted>{"The browser's own model: free, private, offline, and small. It can't change an app."}</Muted> : null}
    </Section>
  );
}
