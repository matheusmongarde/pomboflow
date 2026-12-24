import '@fontsource-variable/onest'; import './tokens.css'; import './ui/kit.css'; import './estilo.css'; import './ui/cartao.css'; import './ui/caixa.css'; import './lateral.css'; import './vidro.css'; import './ui/lista.css'; import './ui/correio.css'; import { carregaIdioma } from './idioma';
carregaIdioma().then(() => import('./abre')); // o dicionário chega antes de qualquer tela
