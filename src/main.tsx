// Nota de build (0.0.767): builds do preview podem falhar com exit 137 (OOM no processo de build,
// erro intermitente deste projeto). Mitigação aplicada via env: ROLLDOWN_WORKER_THREADS,
// TOKIO_WORKER_THREADS e RAYON_NUM_THREADS fixados (reduce paralelismo do bundler nativo no
// sandbox). Nenhuma mudança de comportamento da aplicação.
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import './main.css'
import { applyDesignToDOM, getCachedDesignSettings } from './services/design-settings.ts'

// Aplica imediatamente as variáveis e classes do tema Amber Alert oficial escuro antes da montagem
try {
  applyDesignToDOM(getCachedDesignSettings())
} catch {
  /* intentionally ignored */
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
