import { useEffect, useState } from "react";
import { View } from "react-native";
import { Btn, Field, Muted, Row, Section } from "../../renderer/ui";
import { DEVICE, ask, client, defaultModel, onDevice } from "../../utopia/ai";
import { library } from "../../utopia/device";
import { t } from "../strings";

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
      <Muted>A key alone picks its provider: sk-ant-… Claude · AIza… Gemini · sk-or-… OpenRouter · others OpenAI. Or give any OpenAI-style server (LiteLLM, Ollama, LM Studio) and its key if it needs one. The key stays on this device and only goes to that server; on the web it is stored encrypted, but code running in this page could still read it.</Muted>
      {url === DEVICE ? null : (
        <>
          <Field value={url} onChangeText={setUrl} autoCapitalize="none" placeholder="Server (optional), e.g. http://localhost:11434/v1" accessibilityLabel="AI server" />
          <Field value={key} onChangeText={setKey} secureTextEntry autoCapitalize="none" placeholder="API key" accessibilityLabel="API key" />
          <Field value={model} onChangeText={setModel} autoCapitalize="none" placeholder={defaultModel(key, url) ? `Model (default ${defaultModel(key, url)})` : "Model"} accessibilityLabel="Model" />
        </>
      )}
      <Row>
        {url === DEVICE ? <Btn label="Use a key or server" onPress={() => void save("")} /> : <Btn label="Save & test" kind="primary" onPress={() => void save()} />}
        {builtIn && url !== DEVICE ? <Btn label="Use this browser's AI" onPress={() => void save(DEVICE)} /> : null}
        <View style={{ flex: 1 }}><Muted>{state || on?.name || "No AI yet: AI features are off"}</Muted></View>
      </Row>
      {url === DEVICE ? <Muted>Answers come from the browser's own model: free, private, offline. It is small: it answers questions, chats, and makes simple apps (a list, log, checklist or counter), but can't change an app.</Muted> : null}
    </Section>
  );
}
