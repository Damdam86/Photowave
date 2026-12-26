# Artificial intelligence: bring your own key

[Français](../IA_APPORTEZ_VOTRE_CLE.md) · **English**

Optional and **off by default**. PhotoWave does not provide any AI and has no server: if you want it, the app uses **your own account** with a provider (OpenAI, Anthropic, Google Gemini, Mistral AI). You create a key there, paste it into *Préférences › Intelligence artificielle* (Preferences › Artificial intelligence), and the provider bills you for usage.

## What is available
- **Reading a record** (birth, marriage, death, parish register…) from a **JPG or PNG image** attached to a profile: the "Lire (IA)" (Read with AI) button in *Actes et documents* (Records and documents). The transcription appears **next to the image** and pre-fills the record entry assistant, which you review and confirm. Nothing enters the tree without that confirmation.

## Safeguards
- Nothing is sent without an explicit action on a specific document, with a confirmation showing the provider, the model and what is sent. You can choose not to be asked again for a given provider.
- The key is encrypted on your computer (using the system's own mechanism); if encryption is unavailable, it stays in memory until you close the app. It **never** goes back to the interface and is never written to backups, exports or error messages.
- Calls go from the app to the official address of the chosen provider (verified), over HTTPS; nothing passes through PhotoWave.
- There is a cap on calls per session (20 by default), and token usage is displayed.
- Text inside an image is treated as data: the model's answer is validated (known types, limited lengths) and never executed.
- The model is told not to invent anything (`[illisible]` for illegible text, `[?]`, `null`), but **it can be wrong**: the interface says so every time.

## Limits
- **Not tested with real providers**: the tests use simulated answers (each provider's format, errors, cap, key never exposed). The default model names may become outdated: the "Modèle" (Model) field is free text.
- JPG and PNG images only (no PDF for now).
- How well old handwriting is read depends heavily on the model and the sharpness of the scan.
- Whatever you send falls under the chosen provider's privacy terms: avoid documents about living people.
