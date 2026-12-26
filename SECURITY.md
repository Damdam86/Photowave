# Sécurité

**Français** · [English](SECURITY.en.md)

PhotoWave Nexus manipule des photos et des données familiales : la sécurité et la vie privée sont des priorités.

## Signaler une vulnérabilité

Merci de **ne pas** ouvrir d'issue publique. Utilisez le signalement privé de GitHub
(*Security → Report a vulnerability*) sur ce dépôt. Nous accusons réception sous 7 jours.

## Principes du projet

- Les traitements (EXIF, miniatures, analyse des visages) sont **locaux** ; aucune photo n'est envoyée sur Internet sans action explicite de l'utilisateur.
- La fenêtre Electron est isolée (`contextIsolation`, `sandbox`, pas de `nodeIntegration`). Le script `preload.cjs` n'expose que les canaux IPC déclarés dans une liste blanche.
- Les opérations qui modifient les fichiers d'origine (renommage, copie) ne sortent jamais du dossier cible et n'écrasent jamais un fichier existant.
- Aucun secret ne doit être versionné ni embarqué dans l'application.
