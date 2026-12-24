import { createRoot } from 'react-dom/client'; import { ligaCeu } from './ceu/hora'; import { App } from './App'; import { Avisos } from './ui/base'; import { Voo } from './pombo/Pombo';
ligaCeu(); createRoot(document.getElementById('root')!).render(<Avisos><App /><Voo /></Avisos>);
