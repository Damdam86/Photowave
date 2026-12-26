import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { LANG } from './lib/i18n'
import { applyAppearance, loadAppearance } from './lib/appearance'

document.documentElement.lang = LANG;
applyAppearance(loadAppearance());   // dès le premier affichage : palette, taille du texte, contraste

createRoot(document.getElementById("root")!).render(<App />);
