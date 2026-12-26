import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './index.css'
import { applyAppearance, loadAppearance } from './lib/appearance'

applyAppearance(loadAppearance());   // dès le premier affichage : palette, taille du texte, contraste

createRoot(document.getElementById("root")!).render(<App />);
