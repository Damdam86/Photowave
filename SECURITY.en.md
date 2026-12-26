# Security

[Français](SECURITY.md) · **English**

PhotoWave Nexus handles family photos and data: security and privacy are priorities.

## Reporting a vulnerability

Please **do not** open a public issue. Use GitHub's private reporting
(*Security → Report a vulnerability*) on this repository. We acknowledge reports within 7 days.

## Project principles

- Processing (EXIF, thumbnails, face analysis) is **local**; no photo is sent over the Internet without an explicit action by the user.
- The Electron window is isolated (`contextIsolation`, `sandbox`, no `nodeIntegration`). The `preload.cjs` script only exposes IPC channels declared in an allow list.
- Operations that touch original files (rename, copy) never leave the target folder and never overwrite an existing file.
- No secret may be committed or shipped in the application.
